export interface ConnectedClientInfo {
  id: string;
  ip: string;
  isLocal: boolean;
  device: string;
  path: string;
  role: string;
  standalone: boolean;
  connectedAt: string;
}

export function normalizeClientIp(raw: string | undefined): {
  ip: string;
  isLocal: boolean;
} {
  let ip = (raw || '').split(',')[0].trim();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  if (!ip || ip === '::1') {
    ip = '127.0.0.1';
  }
  const isLocal = ip === '127.0.0.1' || ip === 'localhost';
  return { ip, isLocal };
}

export function parseDeviceLabel(userAgent: string | undefined): string {
  const ua = userAgent || '';

  let osLabel = 'Dispositivo';
  if (/iPad/i.test(ua)) {
    osLabel = 'iPad';
  } else if (/iPhone/i.test(ua)) {
    osLabel = 'iPhone';
  } else if (/Android/i.test(ua)) {
    osLabel = /Mobile/i.test(ua) ? 'Telefono Android' : 'Tablet Android';
  } else if (/Windows/i.test(ua)) {
    osLabel = 'Windows PC';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    osLabel = 'Mac';
  } else if (/Linux/i.test(ua)) {
    osLabel = 'Linux';
  }

  let browserLabel = 'Browser';
  if (/Edg\//i.test(ua)) {
    browserLabel = 'Edge';
  } else if (/OPR\//i.test(ua)) {
    browserLabel = 'Opera';
  } else if (/Firefox\//i.test(ua)) {
    browserLabel = 'Firefox';
  } else if (/CriOS\//i.test(ua) || /Chrome\//i.test(ua)) {
    browserLabel = 'Chrome';
  } else if (/Safari\//i.test(ua)) {
    browserLabel = 'Safari';
  }

  return `${osLabel} • ${browserLabel}`;
}

export function resolveClientRole(path: string): string {
  const clean = path.split('?')[0] || '/';
  const tableMatch = /^\/play\/table\/(\d+)/.exec(clean);
  if (tableMatch) {
    return `Giocatore WH (Tavolo ${tableMatch[1]})`;
  }
  if (clean === '/play' || clean.startsWith('/play/')) {
    return 'Giocatori WH';
  }
  if (clean === '/live/warhammer') return 'TV Warhammer';
  if (clean === '/live/magic') return 'TV Magic';
  if (clean === '/live/split') return 'TV Split';
  if (clean === '/live' || clean.startsWith('/live/')) return 'Hub Proiettori';
  if (clean === '/warhammer') return 'TO Warhammer';
  if (clean === '/magic') return 'TO Magic';
  if (clean === '/') return 'Console Home';
  return 'Connesso';
}

export class ConnectedClientsRegistry {
  private clients = new Map<string, ConnectedClientInfo>();

  add(
    id: string,
    ipRaw: string | undefined,
    userAgent: string | undefined
  ): ConnectedClientInfo {
    const { ip, isLocal } = normalizeClientIp(ipRaw);
    const info: ConnectedClientInfo = {
      id,
      ip,
      isLocal,
      device: parseDeviceLabel(userAgent),
      path: '/',
      role: 'Connesso',
      standalone: false,
      connectedAt: new Date().toISOString(),
    };
    this.clients.set(id, info);
    return info;
  }

  updatePresence(
    id: string,
    payload: { path?: string; standalone?: boolean }
  ): { client: ConnectedClientInfo; changed: boolean } | null {
    const existing = this.clients.get(id);
    if (!existing) return null;

    const nextPath =
      typeof payload.path === 'string' && payload.path.startsWith('/')
        ? payload.path
        : existing.path;
    const nextStandalone =
      typeof payload.standalone === 'boolean'
        ? payload.standalone
        : existing.standalone;
    const nextRole = resolveClientRole(nextPath);

    const changed =
      existing.path !== nextPath ||
      existing.standalone !== nextStandalone ||
      existing.role !== nextRole;

    existing.path = nextPath;
    existing.standalone = nextStandalone;
    existing.role = nextRole;

    return { client: existing, changed };
  }

  remove(id: string): ConnectedClientInfo | null {
    const existing = this.clients.get(id) ?? null;
    this.clients.delete(id);
    return existing;
  }

  list(): ConnectedClientInfo[] {
    return Array.from(this.clients.values()).sort((a, b) => {
      if (a.isLocal !== b.isLocal) return a.isLocal ? 1 : -1;
      return b.connectedAt.localeCompare(a.connectedAt);
    });
  }
}
