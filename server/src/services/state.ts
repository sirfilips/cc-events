import Database from 'better-sqlite3';
import { computeEloStakesPreview, EloStakesPreview } from './elo';
import {
  computeEventStandings,
  computeLeagueStandings,
  MtgLeagueStandingRow,
  MtgStandingRow,
} from './mtgStandings';
import { MtgEventRow, MtgLeagueRow } from '../db/database';

export type WarhammerScreenMode = 'warhammer_live' | 'warhammer_elo';
export type MagicScreenMode = 'magic_event' | 'magic_league';
export type TimerChannel = 'warhammer' | 'magic';

export interface TimerPublicState {
  durationSeconds: number;
  remainingSeconds: number;
  isRunning: boolean;
  updatedAt: number;
}

export interface TimersState {
  warhammer: TimerPublicState;
  magic: TimerPublicState;
}

export interface ProjectorScreensState {
  warhammer: {
    mode: WarhammerScreenMode;
  };
  magic: {
    mode: MagicScreenMode;
    selectedEventId: number | null;
    selectedLeagueId: number | null;
  };
}

export type ProjectorUpdatePayload =
  | {
      screen: 'warhammer';
      mode: WarhammerScreenMode;
    }
  | {
      screen: 'magic';
      mode?: MagicScreenMode;
      selectedEventId?: number | null;
      selectedLeagueId?: number | null;
    };

export class RoomTimerManager {
  private durationSeconds: number;
  private remainingSeconds: number;
  private isRunning = false;
  private lastTickMs: number | null = null;
  private onExpireOrTick?: (state: TimerPublicState) => void;
  private intervalHandle: NodeJS.Timeout | null = null;

  constructor(defaultMinutes = 150) {
    this.durationSeconds = defaultMinutes * 60;
    this.remainingSeconds = defaultMinutes * 60;
  }

  public bindListener(cb: (state: TimerPublicState) => void): void {
    this.onExpireOrTick = cb;
    if (!this.intervalHandle) {
      this.intervalHandle = setInterval(() => {
        if (!this.isRunning) return;
        const prev = this.remainingSeconds;
        const current = this.syncElapsed();
        if (prev > 0 && current <= 0) {
          this.onExpireOrTick?.(this.getPublicState());
        }
      }, 1000);
    }
  }

  public dispose(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  private syncElapsed(): number {
    if (!this.isRunning || this.lastTickMs === null) {
      return this.remainingSeconds;
    }
    const now = Date.now();
    const elapsedSec = Math.floor((now - this.lastTickMs) / 1000);
    if (elapsedSec > 0) {
      this.remainingSeconds = this.remainingSeconds - elapsedSec;
      this.lastTickMs += elapsedSec * 1000;
    }
    return this.remainingSeconds;
  }

  public start(): TimerPublicState {
    this.syncElapsed();
    if (!this.isRunning) {
      this.isRunning = true;
      this.lastTickMs = Date.now();
    }
    return this.getPublicState();
  }

  public pause(): TimerPublicState {
    this.syncElapsed();
    this.isRunning = false;
    this.lastTickMs = null;
    return this.getPublicState();
  }

  public reset(): TimerPublicState {
    this.isRunning = false;
    this.lastTickMs = null;
    this.remainingSeconds = this.durationSeconds;
    return this.getPublicState();
  }

  public setDurationMinutes(minutes: number): TimerPublicState {
    const clampedMin = Math.max(1, Math.min(600, Math.round(minutes)));
    this.durationSeconds = clampedMin * 60;
    this.remainingSeconds = this.durationSeconds;
    this.isRunning = false;
    this.lastTickMs = null;
    return this.getPublicState();
  }

  public getPublicState(): TimerPublicState {
    this.syncElapsed();
    return {
      durationSeconds: this.durationSeconds,
      remainingSeconds: this.remainingSeconds,
      isRunning: this.isRunning,
      updatedAt: Date.now(),
    };
  }
}

export const roomTimer = new RoomTimerManager(150);
export const magicTimer = new RoomTimerManager(50);

export const timers: Record<TimerChannel, RoomTimerManager> = {
  warhammer: roomTimer,
  magic: magicTimer,
};

export function getTimersState(): TimersState {
  return {
    warhammer: roomTimer.getPublicState(),
    magic: magicTimer.getPublicState(),
  };
}

export function disposeAllTimers(): void {
  roomTimer.dispose();
  magicTimer.dispose();
}

let projectorScreensState: ProjectorScreensState = {
  warhammer: {
    mode: 'warhammer_live',
  },
  magic: {
    mode: 'magic_event',
    selectedEventId: null,
    selectedLeagueId: null,
  },
};

export function getProjectorState(): ProjectorScreensState {
  return {
    warhammer: { ...projectorScreensState.warhammer },
    magic: { ...projectorScreensState.magic },
  };
}

export function clearDeletedEventFromProjector(
  db: Database.Database,
  deletedEventId: number
): void {
  if (projectorScreensState.magic.selectedEventId === deletedEventId) {
    const fallback = db
      .prepare(
        `SELECT id FROM mtg_events ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'seating' THEN 1 ELSE 2 END, id DESC LIMIT 1`
      )
      .get() as { id: number } | undefined;
    projectorScreensState.magic.selectedEventId = fallback?.id ?? null;
  }
}

export function setProjectorState(
  db: Database.Database,
  payload: ProjectorUpdatePayload
): ProjectorScreensState {
  if (payload.screen === 'warhammer') {
    projectorScreensState = {
      ...projectorScreensState,
      warhammer: {
        mode: payload.mode,
      },
    };
    return getProjectorState();
  }

  const nextMode = payload.mode ?? projectorScreensState.magic.mode;
  let selectedEventId =
    payload.selectedEventId !== undefined
      ? payload.selectedEventId
      : projectorScreensState.magic.selectedEventId;
  let selectedLeagueId =
    payload.selectedLeagueId !== undefined
      ? payload.selectedLeagueId
      : projectorScreensState.magic.selectedLeagueId;

  if (nextMode === 'magic_event' && !selectedEventId) {
    const latestEvent = db
      .prepare(
        `SELECT id FROM mtg_events ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'seating' THEN 1 ELSE 2 END, id DESC LIMIT 1`
      )
      .get() as { id: number } | undefined;
    selectedEventId = latestEvent?.id ?? null;
  }

  if (nextMode === 'magic_league' && !selectedLeagueId) {
    const latestLeague = db
      .prepare(
        `SELECT id FROM mtg_leagues ORDER BY is_active DESC, id DESC LIMIT 1`
      )
      .get() as { id: number } | undefined;
    selectedLeagueId = latestLeague?.id ?? null;
  }

  projectorScreensState = {
    ...projectorScreensState,
    magic: {
      mode: nextMode,
      selectedEventId,
      selectedLeagueId,
    },
  };

  return getProjectorState();
}

export interface WhMatchEnriched {
  id: number;
  table_number: number;
  player1_id: number;
  player1_name: string;
  player1_nickname: string;
  player1_elo: number;
  player1_matches: number;
  player1_faction: string;
  player2_id: number;
  player2_name: string;
  player2_nickname: string;
  player2_elo: number;
  player2_matches: number;
  player2_faction: string;
  p1_primary: number;
  p1_secondary: number;
  p1_battle_ready: number;
  p1_total: number;
  p2_primary: number;
  p2_secondary: number;
  p2_battle_ready: number;
  p2_total: number;
  battle_round: number;
  status: 'active' | 'completed';
  p1_elo_before: number | null;
  p1_elo_after: number | null;
  p1_elo_delta: number | null;
  p2_elo_before: number | null;
  p2_elo_after: number | null;
  p2_elo_delta: number | null;
  undo_count: number;
  elo_preview: EloStakesPreview | null;
  created_at: string;
  completed_at: string | null;
}

export function queryWhMatches(
  db: Database.Database,
  statusFilter?: 'active' | 'completed'
): WhMatchEnriched[] {
  const whereClause = statusFilter ? 'WHERE m.status = ?' : '';
  const stmt = db.prepare(`
    SELECT
      m.*,
      p1.name AS player1_name,
      p1.nickname AS player1_nickname,
      p1.elo_rating AS player1_elo,
      p1.matches_played AS player1_matches,
      p2.name AS player2_name,
      p2.nickname AS player2_nickname,
      p2.elo_rating AS player2_elo,
      p2.matches_played AS player2_matches,
      (SELECT COUNT(*) FROM wh_score_logs l WHERE l.match_id = m.id) AS undo_count
    FROM wh_matches m
    JOIN players p1 ON p1.id = m.player1_id
    JOIN players p2 ON p2.id = m.player2_id
    ${whereClause}
    ORDER BY
      CASE WHEN m.status = 'active' THEN 0 ELSE 1 END,
      m.table_number ASC,
      m.completed_at DESC,
      m.id DESC
  `);

  const rows = (statusFilter ? stmt.all(statusFilter) : stmt.all()) as Array<
    Record<string, any>
  >;

  return rows.map((r) => {
    const p1Total = r.p1_primary + r.p1_secondary + r.p1_battle_ready;
    const p2Total = r.p2_primary + r.p2_secondary + r.p2_battle_ready;
    const eloPreview =
      r.status === 'active'
        ? computeEloStakesPreview(
            r.player1_elo,
            r.player1_matches,
            r.player2_elo,
            r.player2_matches,
            p1Total,
            p2Total
          )
        : null;

    return {
      id: r.id,
      table_number: r.table_number,
      player1_id: r.player1_id,
      player1_name: r.player1_name,
      player1_nickname: r.player1_nickname,
      player1_elo: r.player1_elo,
      player1_matches: r.player1_matches,
      player1_faction: r.player1_faction,
      player2_id: r.player2_id,
      player2_name: r.player2_name,
      player2_nickname: r.player2_nickname,
      player2_elo: r.player2_elo,
      player2_matches: r.player2_matches,
      player2_faction: r.player2_faction,
      p1_primary: r.p1_primary,
      p1_secondary: r.p1_secondary,
      p1_battle_ready: r.p1_battle_ready,
      p1_total: p1Total,
      p2_primary: r.p2_primary,
      p2_secondary: r.p2_secondary,
      p2_battle_ready: r.p2_battle_ready,
      p2_total: p2Total,
      battle_round: r.battle_round,
      status: r.status,
      p1_elo_before: r.p1_elo_before,
      p1_elo_after: r.p1_elo_after,
      p1_elo_delta: r.p1_elo_delta,
      p2_elo_before: r.p2_elo_before,
      p2_elo_after: r.p2_elo_after,
      p2_elo_delta: r.p2_elo_delta,
      undo_count: r.undo_count,
      elo_preview: eloPreview,
      created_at: r.created_at,
      completed_at: r.completed_at,
    };
  });
}

export interface PlayerWithLastDelta {
  id: number;
  name: string;
  nickname: string;
  game: 'warhammer' | 'magic';
  elo_rating: number;
  matches_played: number;
  created_at: string;
  last_elo_delta: number | null;
}

export function queryPlayersWithLastDelta(
  db: Database.Database,
  orderBy: 'name' | 'elo' = 'name',
  limit?: number,
  game?: 'warhammer' | 'magic'
): PlayerWithLastDelta[] {
  const orderSql =
    orderBy === 'elo'
      ? 'ORDER BY p.elo_rating DESC, p.matches_played DESC, p.name ASC'
      : 'ORDER BY p.name ASC';
  const whereSql = game ? 'WHERE p.game = ?' : '';
  const limitSql = limit ? `LIMIT ${Number(limit)}` : '';

  const stmt = db.prepare(`
      SELECT
        p.*,
        (
          SELECT CASE
            WHEN m.player1_id = p.id THEN m.p1_elo_delta
            ELSE m.p2_elo_delta
          END
          FROM wh_matches m
          WHERE m.status = 'completed' AND (m.player1_id = p.id OR m.player2_id = p.id)
          ORDER BY m.completed_at DESC, m.id DESC
          LIMIT 1
        ) AS last_elo_delta
      FROM players p
      ${whereSql}
      ${orderSql}
      ${limitSql}
    `);

  const rows = (game ? stmt.all(game) : stmt.all()) as PlayerWithLastDelta[];

  return rows;
}

export function getEventDetail(db: Database.Database, eventId: number) {
  const event = db
    .prepare(
      `SELECT e.*, l.name AS league_name
       FROM mtg_events e
       LEFT JOIN mtg_leagues l ON l.id = e.league_id
       WHERE e.id = ?`
    )
    .get(eventId) as (MtgEventRow & { league_name: string | null }) | undefined;

  if (!event) return null;

  const players = db
    .prepare(
      `SELECT ep.id, ep.event_id, ep.player_id, ep.seat_number, ep.dropped,
              p.name, p.nickname, p.elo_rating
       FROM mtg_event_players ep
       JOIN players p ON p.id = ep.player_id
       WHERE ep.event_id = ?
       ORDER BY COALESCE(ep.seat_number, 9999) ASC, p.name ASC`
    )
    .all(eventId) as Array<{
    id: number;
    event_id: number;
    player_id: number;
    seat_number: number | null;
    dropped: number;
    name: string;
    nickname: string;
    elo_rating: number;
  }>;

  const pairings = db
    .prepare(
      `SELECT pr.*,
              p1.name AS player1_name, p1.nickname AS player1_nickname,
              p2.name AS player2_name, p2.nickname AS player2_nickname
       FROM mtg_pairings pr
       JOIN players p1 ON p1.id = pr.player1_id
       LEFT JOIN players p2 ON p2.id = pr.player2_id
       WHERE pr.event_id = ?
       ORDER BY pr.round_number ASC, pr.table_number ASC`
    )
    .all(eventId) as Array<Record<string, any>>;

  const standings: MtgStandingRow[] = computeEventStandings(players, pairings as any);

  return {
    event,
    players,
    pairings,
    standings,
  };
}

export function getLeagueDetail(db: Database.Database, leagueId: number) {
  const league = db
    .prepare(`SELECT * FROM mtg_leagues WHERE id = ?`)
    .get(leagueId) as MtgLeagueRow | undefined;

  if (!league) return null;

  const events = db
    .prepare(`SELECT * FROM mtg_events WHERE league_id = ? ORDER BY id DESC`)
    .all(leagueId) as MtgEventRow[];

  const enrichedEvents: Array<
    MtgEventRow & { player_count: number; winner_name: string | null }
  > = [];

  const eventsData = events.map((ev) => {
    const players = db
      .prepare(
        `SELECT ep.player_id, ep.seat_number, ep.dropped, p.name, p.nickname
         FROM mtg_event_players ep
         JOIN players p ON p.id = ep.player_id
         WHERE ep.event_id = ?`
      )
      .all(ev.id) as any[];
    const pairings = db
      .prepare(`SELECT * FROM mtg_pairings WHERE event_id = ?`)
      .all(ev.id) as any[];
    const evStandings = computeEventStandings(players, pairings);
    const winnerName =
      ev.current_round > 0 &&
      evStandings.length > 0 &&
      evStandings[0].matches_completed > 0
        ? evStandings[0].name
        : null;
    enrichedEvents.push({
      ...ev,
      player_count: players.length,
      winner_name: winnerName,
    });
    return { eventId: ev.id, players, pairings };
  });

  const standings: MtgLeagueStandingRow[] = computeLeagueStandings(eventsData);

  return {
    league,
    events: enrichedEvents,
    standings,
  };
}

export function buildLiveSnapshot(db: Database.Database) {
  const timersState = getTimersState();
  const screens = getProjectorState();
  const whActiveMatches = queryWhMatches(db, 'active');
  const whLeaderboard = queryPlayersWithLastDelta(db, 'elo', undefined, 'warhammer');

  let magicEvent = null;
  let targetEventId = screens.magic.selectedEventId;
  if (!targetEventId) {
    const fallbackEvent = db
      .prepare(
        `SELECT id FROM mtg_events ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'seating' THEN 1 ELSE 2 END, id DESC LIMIT 1`
      )
      .get() as { id: number } | undefined;
    targetEventId = fallbackEvent?.id ?? null;
  }
  if (targetEventId) {
    magicEvent = getEventDetail(db, targetEventId);
  }

  let magicLeague = null;
  let targetLeagueId = screens.magic.selectedLeagueId;
  if (!targetLeagueId) {
    const fallbackLeague = db
      .prepare(`SELECT id FROM mtg_leagues ORDER BY is_active DESC, id DESC LIMIT 1`)
      .get() as { id: number } | undefined;
    targetLeagueId = fallbackLeague?.id ?? null;
  }
  if (targetLeagueId) {
    magicLeague = getLeagueDetail(db, targetLeagueId);
  }

  return {
    timer: timersState.warhammer,
    timers: timersState,
    screens,
    whActiveMatches,
    whLeaderboard,
    magicEvent,
    magicLeague,
  };
}
