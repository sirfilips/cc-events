import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import Database from 'better-sqlite3';
import { createPlayersRouter } from './routes/players';
import { createWarhammerRouter } from './routes/warhammer';
import { createMagicRouter } from './routes/magic';
import { createLiveRouter } from './routes/live';
import { ConnectedClientsRegistry } from './services/clients';
import {
  buildLiveSnapshot,
  getProjectorState,
  getTimersState,
  magicTimer,
  ProjectorUpdatePayload,
  roomTimer,
  setProjectorState,
  TimerChannel,
  timers,
} from './services/state';

export function createServerApp(db: Database.Database, port = 3001) {
  const app = express();
  const httpServer = http.createServer(app);
  const clientsRegistry = new ConnectedClientsRegistry();
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    },
  });

  app.use(cors());
  app.use(express.json());

  const emitTimers = () => {
    io.emit('timer:state', roomTimer.getPublicState());
    io.emit('timers:state', getTimersState());
  };

  const emitProjector = () => {
    io.emit('projector:state', getProjectorState());
  };

  const emitClients = () => {
    io.emit('clients:state', clientsRegistry.list());
  };

  const broadcastLive = () => {
    io.emit('live:snapshot', buildLiveSnapshot(db));
  };

  roomTimer.bindListener(() => {
    emitTimers();
    broadcastLive();
  });

  magicTimer.bindListener(() => {
    emitTimers();
    broadcastLive();
  });

  io.on('connection', (socket) => {
    const xff = socket.handshake.headers['x-forwarded-for'];
    const forwardedIp = Array.isArray(xff) ? xff[0] : xff;
    const rawIp = forwardedIp || socket.handshake.address;
    const userAgent = socket.handshake.headers['user-agent'];
    const client = clientsRegistry.add(socket.id, rawIp, userAgent);

    console.log(
      `[LAN] + Connesso: ${client.ip}${client.isLocal ? ' (locale)' : ''} (${client.device}) — Totale: ${clientsRegistry.list().length}`
    );

    socket.emit('timer:state', roomTimer.getPublicState());
    socket.emit('timers:state', getTimersState());
    socket.emit('projector:state', getProjectorState());
    socket.emit('live:snapshot', buildLiveSnapshot(db));
    emitClients();

    socket.on(
      'client:hello',
      (payload?: { path?: string; standalone?: boolean }) => {
        if (!payload || typeof payload !== 'object') return;
        const result = clientsRegistry.updatePresence(socket.id, payload);
        if (result && result.changed) {
          const c = result.client;
          console.log(
            `[LAN] -> ${c.ip} (${c.device}) su ${c.role} [${c.path}]${c.standalone ? ' [PWA]' : ''}`
          );
          emitClients();
        }
      }
    );

    socket.on('disconnect', () => {
      const removed = clientsRegistry.remove(socket.id);
      if (removed) {
        console.log(
          `[LAN] - Disconnesso: ${removed.ip} (${removed.device}) — Totale: ${clientsRegistry.list().length}`
        );
        emitClients();
      }
    });

    const getTarget = (channel?: TimerChannel) =>
      channel === 'magic' ? timers.magic : timers.warhammer;

    socket.on('timer:start', (payload?: { channel?: TimerChannel }) => {
      getTarget(payload?.channel).start();
      emitTimers();
      broadcastLive();
    });

    socket.on('timer:pause', (payload?: { channel?: TimerChannel }) => {
      getTarget(payload?.channel).pause();
      emitTimers();
      broadcastLive();
    });

    socket.on('timer:reset', (payload?: { channel?: TimerChannel }) => {
      getTarget(payload?.channel).reset();
      emitTimers();
      broadcastLive();
    });

    socket.on(
      'timer:set',
      (payload: { channel?: TimerChannel; minutes?: number }) => {
        const mins = Number(payload?.minutes);
        if (Number.isFinite(mins) && mins >= 1 && mins <= 600) {
          getTarget(payload?.channel).setDurationMinutes(mins);
          emitTimers();
          broadcastLive();
        }
      }
    );

    socket.on('projector:set', (payload: ProjectorUpdatePayload) => {
      if (
        !payload ||
        (payload.screen !== 'warhammer' && payload.screen !== 'magic')
      ) {
        return;
      }
      setProjectorState(db, payload);
      emitProjector();
      broadcastLive();
    });
  });

  app.use('/api/players', createPlayersRouter(db, broadcastLive));
  app.use('/api/wh', createWarhammerRouter(db, broadcastLive));
  app.use('/api/mtg', createMagicRouter(db, broadcastLive));
  app.use(
    '/api',
    createLiveRouter(
      db,
      port,
      emitTimers,
      emitProjector,
      broadcastLive,
      () => clientsRegistry.list()
    )
  );

  // Serve built client static files when available (single-port production mode)
  const clientDistDir = path.resolve(__dirname, '../../client/dist');
  const clientIndexFile = path.join(clientDistDir, 'index.html');
  if (fs.existsSync(clientIndexFile)) {
    app.use(
      express.static(clientDistDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json');
          } else if (path.basename(filePath) === 'sw.js') {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
        next();
        return;
      }
      res.sendFile(clientIndexFile);
    });
  }

  return { app, httpServer, io, broadcastLive };
}
