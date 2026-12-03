import { Router } from 'express';
import Database from 'better-sqlite3';
import { WhMatchRow } from '../db/database';
import { calculateWarhammerElo } from '../services/elo';
import { queryPlayersWithLastDelta, queryWhMatches } from '../services/state';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function createWarhammerRouter(
  db: Database.Database,
  broadcastLive: () => void
): Router {
  const router = Router();

  router.get('/matches', (_req, res) => {
    const active = queryWhMatches(db, 'active');
    const completed = queryWhMatches(db, 'completed');
    res.json({ active, completed });
  });

  router.get('/leaderboard', (_req, res) => {
    const players = queryPlayersWithLastDelta(db, 'elo', undefined, 'warhammer');
    res.json(players);
  });

  router.post('/matches', (req, res) => {
    const table_number = Number(req.body?.table_number);
    const player1_id = Number(req.body?.player1_id);
    const player2_id = Number(req.body?.player2_id);
    const player1_faction =
      typeof req.body?.player1_faction === 'string'
        ? req.body.player1_faction.trim()
        : '';
    const player2_faction =
      typeof req.body?.player2_faction === 'string'
        ? req.body.player2_faction.trim()
        : '';

    if (!Number.isInteger(table_number) || table_number < 1) {
      res.status(400).json({ error: 'Numero tavolo non valido.' });
      return;
    }
    if (
      !Number.isInteger(player1_id) ||
      !Number.isInteger(player2_id) ||
      player1_id === player2_id
    ) {
      res
        .status(400)
        .json({ error: 'Seleziona due giocatori diversi per il tavolo.' });
      return;
    }

    const p1 = db
      .prepare(`SELECT id, game FROM players WHERE id = ?`)
      .get(player1_id) as { id: number; game: string } | undefined;
    const p2 = db
      .prepare(`SELECT id, game FROM players WHERE id = ?`)
      .get(player2_id) as { id: number; game: string } | undefined;
    if (!p1 || !p2) {
      res.status(404).json({ error: 'Uno dei giocatori non esiste.' });
      return;
    }
    if (p1.game !== 'warhammer' || p2.game !== 'warhammer') {
      res.status(400).json({
        error: "Seleziona solo giocatori dell'anagrafica Warhammer.",
      });
      return;
    }

    const existingTable = db
      .prepare(
        `SELECT id FROM wh_matches WHERE status = 'active' AND table_number = ?`
      )
      .get(table_number);
    if (existingTable) {
      res.status(409).json({
        error: `Il Tavolo ${table_number} ha già una partita attiva.`,
      });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO wh_matches (table_number, player1_id, player1_faction, player2_id, player2_faction)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        table_number,
        player1_id,
        player1_faction,
        player2_id,
        player2_faction
      );

    const created = queryWhMatches(db, 'active').find(
      (m) => m.id === Number(info.lastInsertRowid)
    );
    broadcastLive();
    res.status(201).json(created);
  });

  router.patch('/matches/:id/score', (req, res) => {
    const id = Number(req.params.id);
    const match = db
      .prepare(`SELECT * FROM wh_matches WHERE id = ?`)
      .get(id) as WhMatchRow | undefined;

    if (!match) {
      res.status(404).json({ error: 'Partita non trovata.' });
      return;
    }
    if (match.status !== 'active') {
      res
        .status(400)
        .json({ error: 'La partita è già conclusa e non può essere modificata.' });
      return;
    }

    const nextP1Primary =
      req.body?.p1_primary !== undefined
        ? clamp(Number(req.body.p1_primary), 0, 50)
        : match.p1_primary;
    const nextP1Secondary =
      req.body?.p1_secondary !== undefined
        ? clamp(Number(req.body.p1_secondary), 0, 40)
        : match.p1_secondary;
    const nextP1Br =
      req.body?.p1_battle_ready !== undefined
        ? Number(req.body.p1_battle_ready) >= 10
          ? 10
          : 0
        : match.p1_battle_ready;

    const nextP2Primary =
      req.body?.p2_primary !== undefined
        ? clamp(Number(req.body.p2_primary), 0, 50)
        : match.p2_primary;
    const nextP2Secondary =
      req.body?.p2_secondary !== undefined
        ? clamp(Number(req.body.p2_secondary), 0, 40)
        : match.p2_secondary;
    const nextP2Br =
      req.body?.p2_battle_ready !== undefined
        ? Number(req.body.p2_battle_ready) >= 10
          ? 10
          : 0
        : match.p2_battle_ready;

    const nextRound =
      req.body?.battle_round !== undefined
        ? clamp(Number(req.body.battle_round), 1, 5)
        : match.battle_round;

    const changed =
      nextP1Primary !== match.p1_primary ||
      nextP1Secondary !== match.p1_secondary ||
      nextP1Br !== match.p1_battle_ready ||
      nextP2Primary !== match.p2_primary ||
      nextP2Secondary !== match.p2_secondary ||
      nextP2Br !== match.p2_battle_ready ||
      nextRound !== match.battle_round;

    if (changed) {
      const snapshot = {
        p1_primary: match.p1_primary,
        p1_secondary: match.p1_secondary,
        p1_battle_ready: match.p1_battle_ready,
        p2_primary: match.p2_primary,
        p2_secondary: match.p2_secondary,
        p2_battle_ready: match.p2_battle_ready,
        battle_round: match.battle_round,
      };

      const tx = db.transaction(() => {
        db.prepare(
          `INSERT INTO wh_score_logs (match_id, snapshot_json) VALUES (?, ?)`
        ).run(id, JSON.stringify(snapshot));

        db.prepare(
          `UPDATE wh_matches
           SET p1_primary = ?, p1_secondary = ?, p1_battle_ready = ?,
               p2_primary = ?, p2_secondary = ?, p2_battle_ready = ?,
               battle_round = ?
           WHERE id = ?`
        ).run(
          nextP1Primary,
          nextP1Secondary,
          nextP1Br,
          nextP2Primary,
          nextP2Secondary,
          nextP2Br,
          nextRound,
          id
        );
      });
      tx();
      broadcastLive();
    }

    const updated = queryWhMatches(db, 'active').find((m) => m.id === id);
    res.json(updated);
  });

  router.post('/matches/:id/undo', (req, res) => {
    const id = Number(req.params.id);
    const match = db
      .prepare(`SELECT * FROM wh_matches WHERE id = ?`)
      .get(id) as WhMatchRow | undefined;

    if (!match) {
      res.status(404).json({ error: 'Partita non trovata.' });
      return;
    }
    if (match.status !== 'active') {
      res.status(400).json({ error: 'Partita già conclusa.' });
      return;
    }

    const latestLog = db
      .prepare(
        `SELECT * FROM wh_score_logs WHERE match_id = ? ORDER BY id DESC LIMIT 1`
      )
      .get(id) as { id: number; snapshot_json: string } | undefined;

    if (!latestLog) {
      res.status(400).json({ error: 'Nessuna azione precedente da annullare.' });
      return;
    }

    const snap = JSON.parse(latestLog.snapshot_json) as {
      p1_primary: number;
      p1_secondary: number;
      p1_battle_ready: number;
      p2_primary: number;
      p2_secondary: number;
      p2_battle_ready: number;
      battle_round: number;
    };

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE wh_matches
         SET p1_primary = ?, p1_secondary = ?, p1_battle_ready = ?,
             p2_primary = ?, p2_secondary = ?, p2_battle_ready = ?,
             battle_round = ?
         WHERE id = ?`
      ).run(
        snap.p1_primary,
        snap.p1_secondary,
        snap.p1_battle_ready,
        snap.p2_primary,
        snap.p2_secondary,
        snap.p2_battle_ready,
        snap.battle_round,
        id
      );

      db.prepare(`DELETE FROM wh_score_logs WHERE id = ?`).run(latestLog.id);
    });
    tx();

    broadcastLive();
    const updated = queryWhMatches(db, 'active').find((m) => m.id === id);
    res.json(updated);
  });

  router.post('/matches/:id/complete', (req, res) => {
    const id = Number(req.params.id);

    const result = db.transaction(() => {
      const match = db
        .prepare(`SELECT * FROM wh_matches WHERE id = ?`)
        .get(id) as WhMatchRow | undefined;

      if (!match) {
        return { error: 'Partita non trovata.', status: 404 as const };
      }
      if (match.status === 'completed') {
        return { error: 'Partita già chiusa.', status: 400 as const };
      }

      const p1 = db
        .prepare(`SELECT id, elo_rating, matches_played FROM players WHERE id = ?`)
        .get(match.player1_id) as {
        id: number;
        elo_rating: number;
        matches_played: number;
      };
      const p2 = db
        .prepare(`SELECT id, elo_rating, matches_played FROM players WHERE id = ?`)
        .get(match.player2_id) as {
        id: number;
        elo_rating: number;
        matches_played: number;
      };

      const p1Total =
        match.p1_primary + match.p1_secondary + match.p1_battle_ready;
      const p2Total =
        match.p2_primary + match.p2_secondary + match.p2_battle_ready;

      const elo = calculateWarhammerElo(
        p1.elo_rating,
        p1.matches_played,
        p1Total,
        p2.elo_rating,
        p2.matches_played,
        p2Total
      );

      db.prepare(
        `UPDATE wh_matches
         SET status = 'completed',
             p1_elo_before = ?, p1_elo_after = ?, p1_elo_delta = ?,
             p2_elo_before = ?, p2_elo_after = ?, p2_elo_delta = ?,
             completed_at = datetime('now')
         WHERE id = ?`
      ).run(
        p1.elo_rating,
        elo.p1After,
        elo.p1Delta,
        p2.elo_rating,
        elo.p2After,
        elo.p2Delta,
        id
      );

      db.prepare(
        `UPDATE players SET elo_rating = ?, matches_played = matches_played + 1 WHERE id = ?`
      ).run(elo.p1After, p1.id);

      db.prepare(
        `UPDATE players SET elo_rating = ?, matches_played = matches_played + 1 WHERE id = ?`
      ).run(elo.p2After, p2.id);

      return { status: 200 as const };
    })();

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    broadcastLive();
    const completedMatch = queryWhMatches(db, 'completed').find(
      (m) => m.id === id
    );
    res.json(completedMatch);
  });

  router.delete('/matches/:id', (req, res) => {
    const id = Number(req.params.id);
    const match = db
      .prepare(`SELECT status FROM wh_matches WHERE id = ?`)
      .get(id) as { status: string } | undefined;

    if (!match) {
      res.status(404).json({ error: 'Partita non trovata.' });
      return;
    }
    if (match.status === 'completed') {
      res
        .status(400)
        .json({ error: 'Non puoi annullare una partita già chiusa.' });
      return;
    }

    db.prepare(`DELETE FROM wh_matches WHERE id = ?`).run(id);
    broadcastLive();
    res.json({ ok: true });
  });

  return router;
}
