import { Router } from 'express';
import Database from 'better-sqlite3';
import { PlayerGame } from '../db/database';
import { queryPlayersWithLastDelta } from '../services/state';

const DEMO_WH_PLAYERS = [
  { name: 'Marco Rossi', nickname: 'Il Capitano' },
  { name: 'Luca Bianchi', nickname: 'Waaagh' },
  { name: 'Andrea Neri', nickname: 'Inquisitore' },
  { name: 'Davide Galli', nickname: 'Necron' },
  { name: 'Matteo Greco', nickname: 'Primarca' },
  { name: 'Federico Bruno', nickname: 'Custode' },
  { name: 'Lorenzo Rinaldi', nickname: 'Tiranide' },
  { name: 'Simone Moretti', nickname: 'Khorne' },
];

const DEMO_MTG_PLAYERS = [
  { name: 'Giulia Verdi', nickname: 'Planeswalker' },
  { name: 'Elena Conti', nickname: 'Bolt' },
  { name: 'Sara Fontana', nickname: 'Control' },
  { name: 'Alessandro Serra', nickname: 'MonoRed' },
  { name: 'Chiara Marchetti', nickname: 'Azorius' },
  { name: 'Pietro Longo', nickname: 'Golgari' },
  { name: 'Valeria Testa', nickname: 'Storm' },
  { name: 'Niccolo Ferri', nickname: 'Eldrazi' },
];

function parseGame(raw: unknown): PlayerGame | null {
  if (raw === 'warhammer' || raw === 'magic') return raw;
  return null;
}

export function createPlayersRouter(
  db: Database.Database,
  broadcastLive: () => void
): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const rawGame = req.query.game;
    let gameFilter: PlayerGame | undefined;
    if (rawGame !== undefined && rawGame !== '') {
      const parsed = parseGame(rawGame);
      if (!parsed) {
        res.status(400).json({ error: 'Gioco anagrafica non valido.' });
        return;
      }
      gameFilter = parsed;
    }
    const players = queryPlayersWithLastDelta(db, 'name', undefined, gameFilter);
    res.json(players);
  });

  router.post('/', (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const nickname =
      typeof req.body?.nickname === 'string' ? req.body.nickname.trim() : '';
    const rawGame = req.body?.game ?? 'warhammer';
    const game = parseGame(rawGame);

    if (!name) {
      res.status(400).json({ error: 'Il nome del giocatore è obbligatorio.' });
      return;
    }
    if (!game) {
      res.status(400).json({ error: 'Seleziona un gioco valido (warhammer o magic).' });
      return;
    }

    const info = db
      .prepare(`INSERT INTO players (name, nickname, game) VALUES (?, ?, ?)`)
      .run(name, nickname, game);

    const created = db
      .prepare(`SELECT *, NULL AS last_elo_delta FROM players WHERE id = ?`)
      .get(info.lastInsertRowid);

    broadcastLive();
    res.status(201).json(created);
  });

  router.patch('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID giocatore non valido.' });
      return;
    }

    const existing = db
      .prepare(`SELECT * FROM players WHERE id = ?`)
      .get(id) as { id: number; name: string; nickname: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Giocatore non trovato.' });
      return;
    }

    const name =
      typeof req.body?.name === 'string'
        ? req.body.name.trim()
        : existing.name;
    const nickname =
      typeof req.body?.nickname === 'string'
        ? req.body.nickname.trim()
        : existing.nickname;

    if (!name) {
      res.status(400).json({ error: 'Il nome non può essere vuoto.' });
      return;
    }

    db.prepare(`UPDATE players SET name = ?, nickname = ? WHERE id = ?`).run(
      name,
      nickname,
      id
    );

    const updated = db.prepare(`SELECT * FROM players WHERE id = ?`).get(id);
    broadcastLive();
    res.json(updated);
  });

  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID giocatore non valido.' });
      return;
    }

    const whRef = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM wh_matches WHERE player1_id = ? OR player2_id = ?`
      )
      .get(id, id) as { cnt: number };
    const mtgRef = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM mtg_event_players WHERE player_id = ?`
      )
      .get(id) as { cnt: number };

    if (whRef.cnt > 0 || mtgRef.cnt > 0) {
      res.status(409).json({
        error:
          'Impossibile eliminare il giocatore: ha già partecipato a partite Warhammer o eventi Magic.',
      });
      return;
    }

    const info = db.prepare(`DELETE FROM players WHERE id = ?`).run(id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Giocatore non trovato.' });
      return;
    }

    broadcastLive();
    res.json({ ok: true });
  });

  router.post('/seed-demo', (req, res) => {
    const rawGame = req.body?.game ?? 'warhammer';
    const game = parseGame(rawGame);
    if (!game) {
      res.status(400).json({ error: 'Seleziona un gioco valido (warhammer o magic).' });
      return;
    }

    const countRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM players WHERE game = ?`)
      .get(game) as { cnt: number };
    if (countRow.cnt > 0) {
      res.status(400).json({
        error: `L'anagrafica ${game === 'warhammer' ? 'Warhammer' : 'Magic'} contiene già dei giocatori.`,
      });
      return;
    }

    const seedList = game === 'warhammer' ? DEMO_WH_PLAYERS : DEMO_MTG_PLAYERS;
    const insertStmt = db.prepare(
      `INSERT INTO players (name, nickname, game) VALUES (?, ?, ?)`
    );
    const tx = db.transaction(() => {
      for (const p of seedList) {
        insertStmt.run(p.name, p.nickname, game);
      }
    });
    tx();

    const players = queryPlayersWithLastDelta(db, 'name', undefined, game);
    broadcastLive();
    res.status(201).json(players);
  });

  return router;
}
