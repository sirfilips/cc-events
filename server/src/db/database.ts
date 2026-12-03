import Database from 'better-sqlite3';
import path from 'path';
import { calculateRecommendedRounds } from '../services/mtgSwiss';

export type PlayerGame = 'warhammer' | 'magic';

export interface PlayerRow {
  id: number;
  name: string;
  nickname: string;
  game: PlayerGame;
  elo_rating: number;
  matches_played: number;
  created_at: string;
}

export interface WhMatchRow {
  id: number;
  table_number: number;
  player1_id: number;
  player1_faction: string;
  player2_id: number;
  player2_faction: string;
  p1_primary: number;
  p1_secondary: number;
  p1_battle_ready: number;
  p2_primary: number;
  p2_secondary: number;
  p2_battle_ready: number;
  battle_round: number;
  status: 'active' | 'completed';
  p1_elo_before: number | null;
  p1_elo_after: number | null;
  p1_elo_delta: number | null;
  p2_elo_before: number | null;
  p2_elo_after: number | null;
  p2_elo_delta: number | null;
  created_at: string;
  completed_at: string | null;
}

export interface MtgLeagueRow {
  id: number;
  name: string;
  season: string;
  is_active: number;
}

export interface MtgEventRow {
  id: number;
  league_id: number | null;
  name: string;
  format: 'draft' | 'cube' | 'constructed';
  current_round: number;
  total_rounds: number;
  status: 'seating' | 'active' | 'completed';
  created_at: string;
}

export interface MtgEventPlayerRow {
  id: number;
  event_id: number;
  player_id: number;
  seat_number: number | null;
  dropped: number;
}

export interface MtgPairingRow {
  id: number;
  event_id: number;
  round_number: number;
  table_number: number;
  player1_id: number;
  player2_id: number | null;
  p1_wins: number;
  p2_wins: number;
  draws: number;
  is_bye: number;
  status: 'pending' | 'completed';
}

export function initDatabase(dbPath?: string): Database.Database {
  const resolvedPath =
    dbPath ||
    process.env.DB_PATH ||
    path.resolve(__dirname, '../../club.db');

  const db = new Database(resolvedPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      nickname TEXT NOT NULL DEFAULT '',
      game TEXT NOT NULL DEFAULT 'warhammer' CHECK (game IN ('warhammer', 'magic')),
      elo_rating INTEGER NOT NULL DEFAULT 1500,
      matches_played INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wh_matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_number INTEGER NOT NULL,
      player1_id INTEGER NOT NULL REFERENCES players(id),
      player1_faction TEXT NOT NULL DEFAULT '',
      player2_id INTEGER NOT NULL REFERENCES players(id),
      player2_faction TEXT NOT NULL DEFAULT '',
      p1_primary INTEGER NOT NULL DEFAULT 0 CHECK (p1_primary BETWEEN 0 AND 50),
      p1_secondary INTEGER NOT NULL DEFAULT 0 CHECK (p1_secondary BETWEEN 0 AND 40),
      p1_battle_ready INTEGER NOT NULL DEFAULT 0 CHECK (p1_battle_ready IN (0, 10)),
      p2_primary INTEGER NOT NULL DEFAULT 0 CHECK (p2_primary BETWEEN 0 AND 50),
      p2_secondary INTEGER NOT NULL DEFAULT 0 CHECK (p2_secondary BETWEEN 0 AND 40),
      p2_battle_ready INTEGER NOT NULL DEFAULT 0 CHECK (p2_battle_ready IN (0, 10)),
      battle_round INTEGER NOT NULL DEFAULT 1 CHECK (battle_round BETWEEN 1 AND 5),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
      p1_elo_before INTEGER,
      p1_elo_after INTEGER,
      p1_elo_delta INTEGER,
      p2_elo_before INTEGER,
      p2_elo_after INTEGER,
      p2_elo_delta INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS wh_score_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL REFERENCES wh_matches(id) ON DELETE CASCADE,
      snapshot_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS mtg_leagues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      season TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
    );

    CREATE TABLE IF NOT EXISTS mtg_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      league_id INTEGER REFERENCES mtg_leagues(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      format TEXT NOT NULL CHECK (format IN ('draft', 'cube', 'constructed')),
      current_round INTEGER NOT NULL DEFAULT 0,
      total_rounds INTEGER NOT NULL DEFAULT 3,
      status TEXT NOT NULL DEFAULT 'seating' CHECK (status IN ('seating', 'active', 'completed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS mtg_event_players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES mtg_events(id) ON DELETE CASCADE,
      player_id INTEGER NOT NULL REFERENCES players(id),
      seat_number INTEGER,
      dropped INTEGER NOT NULL DEFAULT 0 CHECK (dropped IN (0, 1)),
      UNIQUE(event_id, player_id)
    );

    CREATE TABLE IF NOT EXISTS mtg_pairings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES mtg_events(id) ON DELETE CASCADE,
      round_number INTEGER NOT NULL,
      table_number INTEGER NOT NULL,
      player1_id INTEGER NOT NULL REFERENCES players(id),
      player2_id INTEGER REFERENCES players(id),
      p1_wins INTEGER NOT NULL DEFAULT 0,
      p2_wins INTEGER NOT NULL DEFAULT 0,
      draws INTEGER NOT NULL DEFAULT 0,
      is_bye INTEGER NOT NULL DEFAULT 0 CHECK (is_bye IN (0, 1)),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed'))
    );
  `);

  const eventCols = db.prepare(`PRAGMA table_info(mtg_events)`).all() as Array<{
    name: string;
  }>;
  if (!eventCols.some((c) => c.name === 'total_rounds')) {
    db.exec(`ALTER TABLE mtg_events ADD COLUMN total_rounds INTEGER NOT NULL DEFAULT 3;`);
    const existingEvents = db
      .prepare(
        `SELECT e.id, e.current_round,
                (SELECT COUNT(*) FROM mtg_event_players ep WHERE ep.event_id = e.id AND ep.dropped = 0) AS active_count
         FROM mtg_events e`
      )
      .all() as Array<{ id: number; current_round: number; active_count: number }>;
    const updRounds = db.prepare(`UPDATE mtg_events SET total_rounds = ? WHERE id = ?`);
    for (const ev of existingEvents) {
      const rounds = Math.max(
        ev.current_round,
        calculateRecommendedRounds(ev.active_count)
      );
      updRounds.run(rounds, ev.id);
    }
  }

  const playerCols = db.prepare(`PRAGMA table_info(players)`).all() as Array<{
    name: string;
  }>;
  if (!playerCols.some((c) => c.name === 'game')) {
    db.exec(`ALTER TABLE players ADD COLUMN game TEXT NOT NULL DEFAULT 'warhammer';`);
    db.exec(`
      UPDATE players
      SET game = 'magic'
      WHERE id IN (SELECT DISTINCT player_id FROM mtg_event_players)
        AND id NOT IN (
          SELECT player1_id FROM wh_matches
          UNION
          SELECT player2_id FROM wh_matches
        );
    `);
  }

  return db;
}

let sharedDb: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!sharedDb) {
    sharedDb = initDatabase();
  }
  return sharedDb;
}
