import { Router } from 'express';
import Database from 'better-sqlite3';
import os from 'os';
import {
  buildLiveSnapshot,
  getProjectorState,
  getTimersState,
  MagicScreenMode,
  roomTimer,
  setProjectorState,
  TimerChannel,
  timers,
  WarhammerScreenMode,
} from '../services/state';
import { ConnectedClientInfo, normalizeClientIp } from '../services/clients';

export interface LanInterface {
  name: string;
  ip: string;
}

export function getLanInterfaces(): LanInterface[] {
  const nets = os.networkInterfaces();
  const result: LanInterface[] = [];
  for (const [name, iface] of Object.entries(nets)) {
    if (!iface) continue;
    for (const alias of iface) {
      if (alias.family === 'IPv4' && !alias.internal) {
        result.push({ name, ip: alias.address });
      }
    }
  }
  return result;
}

export function getLanAddresses(): string[] {
  return getLanInterfaces().map((item) => item.ip);
}

export function getLocalHostname(): string {
  const raw = os.hostname().trim().toLowerCase() || 'localhost';
  return raw.endsWith('.local') ? raw : `${raw}.local`;
}

function parseChannel(raw: string): TimerChannel | null {
  if (raw === 'warhammer' || raw === 'magic') return raw;
  return null;
}

export function createLiveRouter(
  db: Database.Database,
  port: number,
  emitTimers: () => void,
  emitProjector: () => void,
  broadcastLive: () => void,
  getConnectedClients: () => ConnectedClientInfo[] = () => []
): Router {
  const router = Router();

  router.get('/network-info', (req, res) => {
    const interfaces = getLanInterfaces();
    const xff = req.headers['x-forwarded-for'];
    const forwarded = Array.isArray(xff) ? xff[0] : xff;
    const { ip: clientIp, isLocal } = normalizeClientIp(
      forwarded || req.socket.remoteAddress
    );
    const isHostPc = isLocal || interfaces.some((i) => i.ip === clientIp);
    res.json({
      ips: interfaces.map((i) => i.ip),
      interfaces,
      hostname: os.hostname(),
      localHost: getLocalHostname(),
      isHostPc,
      serverPort: port,
      devClientPort: 5173,
    });
  });

  router.get('/connected-clients', (_req, res) => {
    const clients = getConnectedClients();
    res.json({
      clients,
      count: clients.length,
    });
  });

  router.get('/live-snapshot', (_req, res) => {
    res.json(buildLiveSnapshot(db));
  });

  // Dual timers endpoints
  router.get('/timers', (_req, res) => {
    res.json(getTimersState());
  });

  router.post('/timers/:channel/start', (req, res) => {
    const channel = parseChannel(req.params.channel);
    if (!channel) {
      res.status(400).json({ error: 'Canale timer non valido.' });
      return;
    }
    timers[channel].start();
    emitTimers();
    broadcastLive();
    res.json(getTimersState());
  });

  router.post('/timers/:channel/pause', (req, res) => {
    const channel = parseChannel(req.params.channel);
    if (!channel) {
      res.status(400).json({ error: 'Canale timer non valido.' });
      return;
    }
    timers[channel].pause();
    emitTimers();
    broadcastLive();
    res.json(getTimersState());
  });

  router.post('/timers/:channel/reset', (req, res) => {
    const channel = parseChannel(req.params.channel);
    if (!channel) {
      res.status(400).json({ error: 'Canale timer non valido.' });
      return;
    }
    timers[channel].reset();
    emitTimers();
    broadcastLive();
    res.json(getTimersState());
  });

  router.post('/timers/:channel/set', (req, res) => {
    const channel = parseChannel(req.params.channel);
    if (!channel) {
      res.status(400).json({ error: 'Canale timer non valido.' });
      return;
    }
    const minutes = Number(req.body?.minutes);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 600) {
      res
        .status(400)
        .json({ error: 'Inserisci una durata valida tra 1 e 600 minuti.' });
      return;
    }
    timers[channel].setDurationMinutes(minutes);
    emitTimers();
    broadcastLive();
    res.json(getTimersState());
  });

  // Legacy Warhammer timer aliases
  router.get('/timer', (_req, res) => {
    res.json(roomTimer.getPublicState());
  });

  router.post('/timer/start', (_req, res) => {
    const state = roomTimer.start();
    emitTimers();
    broadcastLive();
    res.json(state);
  });

  router.post('/timer/pause', (_req, res) => {
    const state = roomTimer.pause();
    emitTimers();
    broadcastLive();
    res.json(state);
  });

  router.post('/timer/reset', (_req, res) => {
    const state = roomTimer.reset();
    emitTimers();
    broadcastLive();
    res.json(state);
  });

  router.post('/timer/set', (req, res) => {
    const minutes = Number(req.body?.minutes);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 600) {
      res
        .status(400)
        .json({ error: 'Inserisci una durata valida tra 1 e 600 minuti.' });
      return;
    }
    const state = roomTimer.setDurationMinutes(minutes);
    emitTimers();
    broadcastLive();
    res.json(state);
  });

  router.get('/projector', (_req, res) => {
    res.json(getProjectorState());
  });

  router.post('/projector', (req, res) => {
    const screen = req.body?.screen;
    if (screen !== 'warhammer' && screen !== 'magic') {
      res
        .status(400)
        .json({ error: 'Specifica uno schermo valido: warhammer o magic.' });
      return;
    }

    if (screen === 'warhammer') {
      const mode = req.body?.mode as WarhammerScreenMode | undefined;
      if (mode !== 'warhammer_live' && mode !== 'warhammer_elo') {
        res
          .status(400)
          .json({ error: 'Modalità schermo Warhammer non valida.' });
        return;
      }
      const next = setProjectorState(db, { screen: 'warhammer', mode });
      emitProjector();
      broadcastLive();
      res.json(next);
      return;
    }

    const mode = req.body?.mode as MagicScreenMode | undefined;
    if (mode !== undefined && mode !== 'magic_event' && mode !== 'magic_league') {
      res.status(400).json({ error: 'Modalità schermo Magic non valida.' });
      return;
    }

    const next = setProjectorState(db, {
      screen: 'magic',
      mode,
      selectedEventId:
        req.body?.selectedEventId !== undefined
          ? req.body.selectedEventId
            ? Number(req.body.selectedEventId)
            : null
          : undefined,
      selectedLeagueId:
        req.body?.selectedLeagueId !== undefined
          ? req.body.selectedLeagueId
            ? Number(req.body.selectedLeagueId)
            : null
          : undefined,
    });

    emitProjector();
    broadcastLive();
    res.json(next);
  });

  return router;
}
