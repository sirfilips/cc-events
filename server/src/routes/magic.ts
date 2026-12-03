import { Router } from 'express';
import Database from 'better-sqlite3';
import {
  assignRandomSeats,
  calculateRecommendedRounds,
  generateConstructedRound1Pairings,
  GeneratedPairing,
  generatePodRound1Pairings,
  generateSwissPairings,
} from '../services/mtgSwiss';
import {
  clearDeletedEventFromProjector,
  getEventDetail,
  getLeagueDetail,
} from '../services/state';
import { MtgEventRow } from '../db/database';

export function createMagicRouter(
  db: Database.Database,
  broadcastLive: () => void
): Router {
  const router = Router();

  const syncSeatingTotalRounds = (eventId: number) => {
    const cnt = db
      .prepare(`SELECT COUNT(*) AS cnt FROM mtg_event_players WHERE event_id = ?`)
      .get(eventId) as { cnt: number };
    const rounds = calculateRecommendedRounds(cnt.cnt);
    db.prepare(
      `UPDATE mtg_events SET total_rounds = ? WHERE id = ? AND current_round = 0`
    ).run(rounds, eventId);
  };

  // --- LEAGUES ---
  router.get('/leagues', (_req, res) => {
    const leagues = db
      .prepare(
        `SELECT l.*,
                (SELECT COUNT(*) FROM mtg_events e WHERE e.league_id = l.id) AS event_count
         FROM mtg_leagues l
         ORDER BY l.is_active DESC, l.id DESC`
      )
      .all();
    res.json(leagues);
  });

  router.post('/leagues', (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const season =
      typeof req.body?.season === 'string' ? req.body.season.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Il nome della lega è obbligatorio.' });
      return;
    }

    const info = db
      .prepare(`INSERT INTO mtg_leagues (name, season, is_active) VALUES (?, ?, 1)`)
      .run(name, season);

    const detail = getLeagueDetail(db, Number(info.lastInsertRowid));
    broadcastLive();
    res.status(201).json(detail);
  });

  router.patch('/leagues/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare(`SELECT * FROM mtg_leagues WHERE id = ?`)
      .get(id) as { id: number; name: string; season: string; is_active: number } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Lega non trovata.' });
      return;
    }

    const name =
      typeof req.body?.name === 'string' ? req.body.name.trim() : existing.name;
    const season =
      typeof req.body?.season === 'string'
        ? req.body.season.trim()
        : existing.season;
    const is_active =
      req.body?.is_active !== undefined
        ? req.body.is_active
          ? 1
          : 0
        : existing.is_active;

    if (!name) {
      res.status(400).json({ error: 'Il nome non può essere vuoto.' });
      return;
    }

    db.prepare(
      `UPDATE mtg_leagues SET name = ?, season = ?, is_active = ? WHERE id = ?`
    ).run(name, season, is_active, id);

    broadcastLive();
    res.json(getLeagueDetail(db, id));
  });

  router.get('/leagues/:id', (req, res) => {
    const id = Number(req.params.id);
    const detail = getLeagueDetail(db, id);
    if (!detail) {
      res.status(404).json({ error: 'Lega non trovata.' });
      return;
    }
    res.json(detail);
  });

  // --- EVENTS ---
  router.get('/events', (_req, res) => {
    const events = db
      .prepare(
        `SELECT e.*, l.name AS league_name,
                (SELECT COUNT(*) FROM mtg_event_players ep WHERE ep.event_id = e.id) AS player_count
         FROM mtg_events e
         LEFT JOIN mtg_leagues l ON l.id = e.league_id
         ORDER BY CASE e.status WHEN 'active' THEN 0 WHEN 'seating' THEN 1 ELSE 2 END, e.id DESC`
      )
      .all();
    res.json(events);
  });

  router.post('/events', (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const format = req.body?.format;
    const league_id =
      req.body?.league_id !== undefined && req.body?.league_id !== null && req.body?.league_id !== ''
        ? Number(req.body.league_id)
        : null;

    if (!name) {
      res.status(400).json({ error: "Il nome dell'evento è obbligatorio." });
      return;
    }
    if (!['draft', 'cube', 'constructed'].includes(format)) {
      res.status(400).json({ error: 'Formato evento non valido.' });
      return;
    }
    if (league_id !== null) {
      const league = db
        .prepare(`SELECT id FROM mtg_leagues WHERE id = ?`)
        .get(league_id);
      if (!league) {
        res.status(404).json({ error: 'Lega selezionata non trovata.' });
        return;
      }
    }

    const info = db
      .prepare(
        `INSERT INTO mtg_events (league_id, name, format, current_round, status)
         VALUES (?, ?, ?, 0, 'seating')`
      )
      .run(league_id, name, format);

    const detail = getEventDetail(db, Number(info.lastInsertRowid));
    broadcastLive();
    res.status(201).json(detail);
  });

  router.get('/events/:id', (req, res) => {
    const id = Number(req.params.id);
    const detail = getEventDetail(db, id);
    if (!detail) {
      res.status(404).json({ error: 'Evento non trovato.' });
      return;
    }
    res.json(detail);
  });

  router.delete('/events/:id', (req, res) => {
    const id = Number(req.params.id);
    const info = db.prepare(`DELETE FROM mtg_events WHERE id = ?`).run(id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Evento non trovato.' });
      return;
    }
    clearDeletedEventFromProjector(db, id);
    broadcastLive();
    res.json({ ok: true });
  });

  // --- EVENT PLAYERS ---
  router.post('/events/:id/players', (req, res) => {
    const eventId = Number(req.params.id);
    const playerId = Number(req.body?.player_id);

    const ev = db
      .prepare(`SELECT * FROM mtg_events WHERE id = ?`)
      .get(eventId) as MtgEventRow | undefined;
    if (!ev) {
      res.status(404).json({ error: 'Evento non trovato.' });
      return;
    }
    if (ev.status === 'completed') {
      res.status(400).json({ error: 'Evento già concluso.' });
      return;
    }

    const player = db
      .prepare(`SELECT id, game FROM players WHERE id = ?`)
      .get(playerId) as { id: number; game: string } | undefined;
    if (!player) {
      res.status(404).json({ error: 'Giocatore non trovato.' });
      return;
    }
    if (player.game !== 'magic') {
      res
        .status(400)
        .json({ error: "Seleziona solo giocatori dell'anagrafica Magic." });
      return;
    }

    try {
      db.prepare(
        `INSERT INTO mtg_event_players (event_id, player_id) VALUES (?, ?)`
      ).run(eventId, playerId);
      syncSeatingTotalRounds(eventId);
    } catch {
      res.status(409).json({ error: 'Giocatore già iscritto a questo evento.' });
      return;
    }

    broadcastLive();
    res.status(201).json(getEventDetail(db, eventId));
  });

  router.delete('/events/:id/players/:playerId', (req, res) => {
    const eventId = Number(req.params.id);
    const playerId = Number(req.params.playerId);

    const ev = db
      .prepare(`SELECT * FROM mtg_events WHERE id = ?`)
      .get(eventId) as MtgEventRow | undefined;
    if (!ev) {
      res.status(404).json({ error: 'Evento non trovato.' });
      return;
    }
    if (ev.current_round > 0) {
      res.status(400).json({
        error: 'A torneo iniziato usa il comando Drop invece di rimuovere il giocatore.',
      });
      return;
    }

    db.prepare(
      `DELETE FROM mtg_event_players WHERE event_id = ? AND player_id = ?`
    ).run(eventId, playerId);
    syncSeatingTotalRounds(eventId);

    broadcastLive();
    res.json(getEventDetail(db, eventId));
  });

  router.patch('/events/:id/players/:playerId', (req, res) => {
    const eventId = Number(req.params.id);
    const playerId = Number(req.params.playerId);
    const dropped = req.body?.dropped ? 1 : 0;

    const info = db
      .prepare(
        `UPDATE mtg_event_players SET dropped = ? WHERE event_id = ? AND player_id = ?`
      )
      .run(dropped, eventId, playerId);

    if (info.changes === 0) {
      res.status(404).json({ error: 'Giocatore non iscritto a questo evento.' });
      return;
    }

    broadcastLive();
    res.json(getEventDetail(db, eventId));
  });

  // --- POD SEATING ---
  router.post('/events/:id/seating', (req, res) => {
    const eventId = Number(req.params.id);
    const ev = db
      .prepare(`SELECT * FROM mtg_events WHERE id = ?`)
      .get(eventId) as MtgEventRow | undefined;

    if (!ev) {
      res.status(404).json({ error: 'Evento non trovato.' });
      return;
    }
    if (ev.current_round > 0) {
      res
        .status(400)
        .json({ error: 'Il pod seating può essere modificato solo prima del Turno 1.' });
      return;
    }

    const activePlayers = db
      .prepare(
        `SELECT player_id FROM mtg_event_players WHERE event_id = ? AND dropped = 0`
      )
      .all(eventId) as Array<{ player_id: number }>;

    if (activePlayers.length < 2) {
      res
        .status(400)
        .json({ error: 'Servono almeno 2 giocatori per assegnare i posti.' });
      return;
    }

    const seats = assignRandomSeats(activePlayers.map((p) => p.player_id));
    const updateSeat = db.prepare(
      `UPDATE mtg_event_players SET seat_number = ? WHERE event_id = ? AND player_id = ?`
    );

    const tx = db.transaction(() => {
      for (const s of seats) {
        updateSeat.run(s.seat_number, eventId, s.player_id);
      }
    });
    tx();

    broadcastLive();
    res.json(getEventDetail(db, eventId));
  });

  // --- NEXT ROUND / SWISS ENGINE ---
  router.post('/events/:id/next-round', (req, res) => {
    const eventId = Number(req.params.id);
    const detail = getEventDetail(db, eventId);

    if (!detail) {
      res.status(404).json({ error: 'Evento non trovato.' });
      return;
    }
    const { event, players, standings, pairings } = detail;

    if (event.status === 'completed') {
      res.status(400).json({ error: "L'evento è già stato completato." });
      return;
    }

    if (event.current_round > 0 && event.current_round >= event.total_rounds) {
      res.status(400).json({
        error: `Tutti i ${event.total_rounds} turni previsti sono stati giocati. Chiudi l'evento per finalizzare la classifica.`,
      });
      return;
    }

    if (event.current_round > 0) {
      const pendingCurrent = pairings.filter(
        (p) => p.round_number === event.current_round && p.status === 'pending'
      );
      if (pendingCurrent.length > 0) {
        res.status(400).json({
          error: `Completa tutti i risultati del Turno ${event.current_round} prima di generare il turno successivo (${pendingCurrent.length} tavoli in attesa).`,
        });
        return;
      }
    }

    const activePlayers = players.filter((p) => !p.dropped);
    if (activePlayers.length < 2) {
      res.status(400).json({
        error: 'Servono almeno 2 giocatori attivi (non droppati) per generare un turno.',
      });
      return;
    }

    const nextRound = event.current_round + 1;
    let generated: GeneratedPairing[] = [];
    let rematchForced = false;

    const tx = db.transaction(() => {
      if (nextRound === 1) {
        if (event.format === 'draft' || event.format === 'cube') {
          let seated = activePlayers
            .filter((p) => p.seat_number !== null)
            .map((p) => ({
              player_id: p.player_id,
              seat_number: p.seat_number!,
            }));

          if (seated.length !== activePlayers.length) {
            seated = assignRandomSeats(activePlayers.map((p) => p.player_id));
            const upd = db.prepare(
              `UPDATE mtg_event_players SET seat_number = ? WHERE event_id = ? AND player_id = ?`
            );
            for (const s of seated) {
              upd.run(s.seat_number, eventId, s.player_id);
            }
          }
          generated = generatePodRound1Pairings(seated);
        } else {
          generated = generateConstructedRound1Pairings(
            activePlayers.map((p) => p.player_id)
          );
        }
      } else {
        const swissResult = generateSwissPairings(
          activePlayers.map((p) => p.player_id),
          standings,
          pairings as any
        );
        generated = swissResult.pairings;
        rematchForced = swissResult.rematchForced;
      }

      const insertPairing = db.prepare(
        `INSERT INTO mtg_pairings
         (event_id, round_number, table_number, player1_id, player2_id, p1_wins, p2_wins, draws, is_bye, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const p of generated) {
        insertPairing.run(
          eventId,
          nextRound,
          p.table_number,
          p.player1_id,
          p.player2_id,
          p.p1_wins,
          p.p2_wins,
          p.draws,
          p.is_bye ? 1 : 0,
          p.status
        );
      }

      if (nextRound === 1) {
        const plannedRounds = calculateRecommendedRounds(activePlayers.length);
        db.prepare(`UPDATE mtg_events SET total_rounds = ? WHERE id = ?`).run(
          plannedRounds,
          eventId
        );
      }

      db.prepare(
        `UPDATE mtg_events SET current_round = ?, status = 'active' WHERE id = ?`
      ).run(nextRound, eventId);
    });

    tx();
    broadcastLive();
    const updated = getEventDetail(db, eventId);
    res.json({ ...updated, rematchForced });
  });

  // --- RECORD PAIRING RESULT ---
  router.patch('/pairings/:id', (req, res) => {
    const pairingId = Number(req.params.id);
    const existing = db
      .prepare(`SELECT * FROM mtg_pairings WHERE id = ?`)
      .get(pairingId) as
      | {
          id: number;
          event_id: number;
          is_bye: number;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Abbinamento non trovato.' });
      return;
    }
    if (existing.is_bye) {
      res.status(400).json({ error: 'Il Bye assegna automaticamente 2-0.' });
      return;
    }

    const resetPending = req.body?.status === 'pending';
    if (resetPending) {
      db.prepare(
        `UPDATE mtg_pairings SET p1_wins = 0, p2_wins = 0, draws = 0, status = 'pending' WHERE id = ?`
      ).run(pairingId);
    } else {
      const p1_wins = Math.max(0, Math.min(2, Number(req.body?.p1_wins ?? 0)));
      const p2_wins = Math.max(0, Math.min(2, Number(req.body?.p2_wins ?? 0)));
      const draws = Math.max(0, Math.min(3, Number(req.body?.draws ?? 0)));

      db.prepare(
        `UPDATE mtg_pairings
         SET p1_wins = ?, p2_wins = ?, draws = ?, status = 'completed'
         WHERE id = ?`
      ).run(p1_wins, p2_wins, draws, pairingId);
    }

    broadcastLive();
    res.json(getEventDetail(db, existing.event_id));
  });

  // --- COMPLETE EVENT ---
  router.post('/events/:id/complete', (req, res) => {
    const eventId = Number(req.params.id);
    const ev = db
      .prepare(`SELECT * FROM mtg_events WHERE id = ?`)
      .get(eventId) as MtgEventRow | undefined;

    if (!ev) {
      res.status(404).json({ error: 'Evento non trovato.' });
      return;
    }

    const pending = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM mtg_pairings WHERE event_id = ? AND status = 'pending'`
      )
      .get(eventId) as { cnt: number };

    if (pending.cnt > 0) {
      res.status(400).json({
        error: `Ci sono ancora ${pending.cnt} tavoli in attesa di risultato.`,
      });
      return;
    }

    db.prepare(`UPDATE mtg_events SET status = 'completed' WHERE id = ?`).run(
      eventId
    );
    broadcastLive();
    res.json(getEventDetail(db, eventId));
  });

  return router;
}
