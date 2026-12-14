import { networkInterfaces } from 'os';

/** Adapters that are not the laptop's real network: virtual switches (Hyper-V, Docker, WSL), VM and VPN adapters. */
const VIRTUAL_ADAPTER = /vethernet|virtual|vmware|vbox|hyper-v|docker|wsl|loopback|bluetooth|tailscale|zerotier|vpn|\btap|\btun|utun|veth|bridge|br-/i;

/** Lower is better: home and office networks are almost always 192.168.x.x, then 10.x.x.x, then 172.16-31.x.x. */
function rank(address: string): number {
  if (address.startsWith('192.168.')) return 0;
  if (address.startsWith('10.')) return 1;
  const second = Number(address.split('.')[1]);
  if (address.startsWith('172.') && second >= 16 && second <= 31) return 2;
  return 3;
}

/**
 * The laptop's own address on its network (e.g. 192.168.1.20), which the server cannot see: it only sees the
 * router's public address, shared by every laptop behind it. Skips loopback, link-local (169.254) and virtual adapters.
 */
export function localIpAddress(): string | undefined {
  const candidates: string[] = [];
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    if (VIRTUAL_ADAPTER.test(name)) continue;
    for (const a of addresses ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      candidates.push(a.address);
    }
  }
  return candidates.sort((x, y) => rank(x) - rank(y))[0];
}
