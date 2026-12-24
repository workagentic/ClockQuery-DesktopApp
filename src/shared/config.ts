/**
 * Central config constants shared by main + renderer. No Node globals here
 * (this file is included in the renderer's tsconfig too) — reading the
 * API_BASE_URL env var happens in main/env.ts, main-process-only.
 */

/** Heartbeat cadence while a timer is running (ms). */
export const HEARTBEAT_INTERVAL_MS = 30_000;

/** If a heartbeat runs this much later than scheduled the machine was asleep (JS is frozen then) - the gap is not tracked time. */
export const SLEEP_GAP_MS = HEARTBEAT_INTERVAL_MS * 2;

/** How often the app tells the server this laptop is on (ms). The server may change it in its answer. */
export const PRESENCE_INTERVAL_MS = 60_000;

/** Most queued power events sent in one ping; a longer backlog goes out in several pings. */
export const PRESENCE_MAX_BATCH = 200;

/** After a wake-up or unlock, ping this soon (ms) instead of waiting for the next tick: the network needs a moment to come back. */
export const PRESENCE_RESUME_PING_DELAY_MS = 3_000;

/** Debounced sync-worker cadence (ms) — spec calls for ~15-20s. */
export const SYNC_INTERVAL_MS = 18_000;

/** Refresh the access token this many ms before it actually expires. */
export const TOKEN_REFRESH_SKEW_MS = 60_000;

/** Windows+L / laptop sleep only pauses the timer if the session is still locked/asleep after this many ms - not immediately. */
export const AUTO_PAUSE_DELAY_MS = 30_000;

/** After an auto-pause actually fires, unlocking/waking only resumes the timer after this many ms - not immediately. */
export const AUTO_RESUME_DELAY_MS = 30_000;

/** Timer bar flyout height (see TimerWidget.tsx) — what the renderer requests when resizing for a long task title; main.ts clamps to its own bounds regardless. */
export const TIMER_BAR_HEIGHT = 48;

/** Longest description of a time entry; the backend column holds the same. */
export const DESCRIPTION_MAX_LENGTH = 200;
