import { NetworkInfo } from '../types';

export interface LanHostOption {
  label: string;
  host: string;
}

export function formatLanUrl(
  host: string,
  port: string | number,
  path = ''
): string {
  const portStr = String(port ?? '').trim();
  const portPart = portStr && portStr !== '80' ? `:${portStr}` : '';
  const cleanPath =
    !path || path === '/'
      ? ''
      : path.startsWith('/')
      ? path
      : `/${path}`;
  return `http://${host}${portPart}${cleanPath}`;
}

export function getActivePort(network: NetworkInfo | null): string {
  if (typeof window !== 'undefined') {
    if (window.location.port) return window.location.port;
    if (window.location.protocol === 'http:') return '80';
  }
  return String(network?.serverPort ?? 3001);
}

export function buildHostOptions(network: NetworkInfo | null): LanHostOption[] {
  const options: LanHostOption[] = [];
  const seen = new Set<string>();

  const ifaces =
    network?.interfaces ??
    (network?.ips ?? []).map((ip) => ({ name: 'Rete locale', ip }));

  for (const iface of ifaces) {
    if (!iface.ip || seen.has(iface.ip)) continue;
    seen.add(iface.ip);
    options.push({ label: iface.name, host: iface.ip });
  }

  if (network?.localHost && !seen.has(network.localHost)) {
    seen.add(network.localHost);
    options.push({ label: 'mDNS (.local)', host: network.localHost });
  }

  return options;
}

function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase();
  return (
    h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]'
  );
}

export function pickDefaultLanHost(network: NetworkInfo | null): string {
  if (typeof window !== 'undefined') {
    const current = window.location.hostname;
    if (current && !isLoopbackHost(current)) {
      return current;
    }
  }

  const ifaces =
    network?.interfaces ??
    (network?.ips ?? []).map((ip) => ({ name: 'Rete locale', ip }));

  const primaryLan = ifaces.find(
    (i) => !/tailscale|vethernet|wsl|docker/i.test(i.name)
  );
  if (primaryLan?.ip) return primaryLan.ip;
  if (ifaces[0]?.ip) return ifaces[0].ip;
  if (network?.localHost) return network.localHost;
  return 'localhost';
}
