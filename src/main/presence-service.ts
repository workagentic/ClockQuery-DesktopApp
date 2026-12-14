import { app, powerMonitor } from 'electron';
import { randomUUID } from 'crypto';
import { appendFileSync } from 'fs';
import { join } from 'path';
import { PRESENCE_INTERVAL_MS, PRESENCE_MAX_BATCH, PRESENCE_RESUME_PING_DELAY_MS } from '../shared/config';
import type { PresenceEventType } from '../shared/types';
import { apiFetch, ApiError } from './api-client';
import { currentEmployeeId } from './timer-service';
import { describeError } from './error-utils';
import { localIpAddress } from './local-ip';
import { getUnsentPresenceEvents, markPresenceEventsSent, prunePresenceEvents, queuePresenceEvent } from './local-db';

/**
 * Tells the server this laptop is on (a ping every PRESENCE_INTERVAL_MS) and what the OS did to it (sleep, lock,
 * shutdown, this app starting or quitting), so IP address and laptop on/off tracking work even when no timer is running.
 * Independent of the timer: neither needs the other.
 *
 * Events are written to the local database first and sent with the next ping, each with the time it really happened,
 * so a laptop that slept or lost its network reports correctly once it reconnects.
 */

interface PresenceAnswer {
  serverTime: string;
  intervalSeconds: number;
}

let started = false;
/** The server refuses pings (a backend without the endpoint, or a token that is not a paired device's): stay quiet until restart. */
let disabledByServer = false;
let timer: NodeJS.Timeout | null = null;
let quickPingTimer: NodeJS.Timeout | null = null;
let inFlight: Promise<void> | null = null;
let intervalMs = PRESENCE_INTERVAL_MS;
/** server time minus this laptop's clock, from the last answer; applied to queued event times. */
let clockOffsetMs = 0;
let powerEventsWired = false;

function logPresence(line: string): void {
  try {
    appendFileSync(join(app.getPath('userData'), 'presence.log'), `[${new Date().toISOString()}] ${line}\n`);
  } catch {
    // best-effort logging only
  }
}

/** Events are tagged with the signed-in employee, so a shared laptop never sends one person's events as another's. */
export function recordPresenceEvent(type: PresenceEventType): void {
  try {
    queuePresenceEvent({
      id: randomUUID(),
      type,
      occurredAt: new Date().toISOString(),
      employeeId: currentEmployeeId(),
    });
  } catch (err) {
    logPresence(`could not queue ${type}: ${describeError(err)}`);
  }
}

/** A laptop clock that is off must not shift the history: move the event by the offset learned from the server's last answer. */
function toServerTime(occurredAt: string): string {
  const shifted = Date.parse(occurredAt) + clockOffsetMs;
  return new Date(Math.min(shifted, Date.now() + clockOffsetMs)).toISOString();
}

function osPlatform(): 'win32' | 'darwin' | 'linux' | undefined {
  return process.platform === 'win32' || process.platform === 'darwin' || process.platform === 'linux' ? process.platform : undefined;
}

function disable(reason: string): void {
  disabledByServer = true;
  stopTimers();
  logPresence(`presence stopped: ${reason}`);
}

function stopTimers(): void {
  if (timer) clearInterval(timer);
  if (quickPingTimer) clearTimeout(quickPingTimer);
  timer = null;
  quickPingTimer = null;
}

function startTimer(): void {
  if (timer) clearInterval(timer);
  timer = setInterval(() => void ping(), intervalMs);
}

/** One ping with every unsent event for the signed-in employee. Never throws; a failure just leaves the events queued. */
export function ping(): Promise<void> {
  if (disabledByServer || !started) return Promise.resolve();
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const batch = getUnsentPresenceEvents(PRESENCE_MAX_BATCH, currentEmployeeId());
      const answer = await apiFetch<PresenceAnswer>('/device-sessions/presence', {
        method: 'POST',
        body: JSON.stringify({
          appVersion: app.getVersion(),
          osPlatform: osPlatform(),
          localIp: localIpAddress(),
          events: batch.map((e) => ({ id: e.id, type: e.type, occurredAt: toServerTime(e.occurredAt) })),
        }),
      });

      markPresenceEventsSent(batch.map((e) => e.id));
      clockOffsetMs = Date.parse(answer.serverTime) - Date.now();

      const nextIntervalMs = answer.intervalSeconds * 1000;
      if (nextIntervalMs >= 15_000 && nextIntervalMs !== intervalMs) {
        intervalMs = nextIntervalMs;
        startTimer();
      }
      // A long offline stretch queues more than one batch: send the rest right away.
      if (batch.length >= PRESENCE_MAX_BATCH) quickPing(1_000);
    } catch (err) {
      // A backend that does not know the endpoint yet (older version) or refuses this token: never an error to the user.
      if (err instanceof ApiError && (err.status === 404 || err.status === 403)) return disable(`the server answered ${err.status}`);
      logPresence(`ping failed, events stay queued: ${describeError(err)}`);
    }
  })().finally(() => {
    inFlight = null;
  });

  return inFlight;
}

/** Ping soon instead of waiting for the next tick: right after a wake-up or unlock, once the network is back. */
function quickPing(delayMs: number): void {
  if (quickPingTimer) clearTimeout(quickPingTimer);
  quickPingTimer = setTimeout(() => void ping(), delayMs);
}

function wirePowerEvents(): void {
  if (powerEventsWired) return;
  powerEventsWired = true;

  // suspend / shutdown: the network is going down, so only queue; the next ping delivers them.
  powerMonitor.on('suspend', () => recordPresenceEvent('suspend'));
  powerMonitor.on('lock-screen', () => {
    recordPresenceEvent('lock');
    void ping();
  });
  powerMonitor.on('resume', () => {
    recordPresenceEvent('resume');
    quickPing(PRESENCE_RESUME_PING_DELAY_MS);
  });
  powerMonitor.on('unlock-screen', () => {
    recordPresenceEvent('unlock');
    quickPing(PRESENCE_RESUME_PING_DELAY_MS);
  });
  // Emitted on Linux and macOS only; on Windows a shutdown reaches us as the app quitting (see sayGoodbye).
  powerMonitor.on('shutdown', () => recordPresenceEvent('shutdown'));
}

/** Call once the device is paired and signed in. */
export function startPresence(): void {
  if (started) return;
  started = true;
  disabledByServer = false;
  intervalMs = PRESENCE_INTERVAL_MS;

  try {
    prunePresenceEvents();
  } catch (err) {
    logPresence(`could not prune the event queue: ${describeError(err)}`);
  }
  wirePowerEvents();
  recordPresenceEvent('app_start');
  startTimer();
  void ping();
}

/** Sign-out / session expiry: stop pinging (the device session is gone, so there is nothing to report to). */
export function stopPresence(): void {
  started = false;
  stopTimers();
}

/**
 * The app is quitting: record it and give the server a moment to hear it. Never delays the quit by more than `timeoutMs`
 * (an offline laptop just keeps the event queued and sends it on the next start).
 */
export async function sayGoodbye(timeoutMs: number): Promise<void> {
  if (!started) return;
  recordPresenceEvent('app_quit');
  await Promise.race([ping(), new Promise<void>((resolve) => setTimeout(resolve, timeoutMs))]);
  stopPresence();
}
