export interface StandingPlayerInput {
  player_id: number;
  name: string;
  nickname: string;
  seat_number?: number | null;
  dropped?: number | boolean;
}

export interface StandingPairingInput {
  player1_id: number;
  player2_id: number | null;
  p1_wins: number;
  p2_wins: number;
  draws: number;
  is_bye: number | boolean;
  status: 'pending' | 'completed';
}

export interface MtgStandingRow {
  rank: number;
  player_id: number;
  name: string;
  nickname: string;
  seat_number: number | null;
  dropped: boolean;
  match_points: number;
  match_wins: number;
  match_losses: number;
  match_draws: number;
  byes: number;
  matches_completed: number;
  game_wins: number;
  game_losses: number;
  game_draws: number;
  omw_pct: number;
  gw_pct: number;
  ogw_pct: number;
}

export interface MtgLeagueStandingRow extends MtgStandingRow {
  events_played: number;
}

interface PlayerAccumulator {
  player_id: number;
  name: string;
  nickname: string;
  seat_number: number | null;
  dropped: boolean;
  match_points: number;
  match_wins: number;
  match_losses: number;
  match_draws: number;
  byes: number;
  matches_completed: number;
  game_wins: number;
  game_losses: number;
  game_draws: number;
  opponents: number[];
}

const FLOOR_PCT = 0.33;

function roundPct(ratio: number): number {
  return Math.round(ratio * 10000) / 100;
}

function getMatchWinPct(acc: PlayerAccumulator): number {
  if (acc.matches_completed === 0) return 0;
  return acc.match_points / (acc.matches_completed * 3);
}

function getGameWinPct(acc: PlayerAccumulator): number {
  const totalGames = acc.game_wins + acc.game_losses + acc.game_draws;
  if (totalGames === 0) return 0;
  return (acc.game_wins * 3 + acc.game_draws) / (totalGames * 3);
}

function accumulatePairings(
  map: Map<number, PlayerAccumulator>,
  pairings: StandingPairingInput[]
): void {
  for (const p of pairings) {
    if (p.status !== 'completed') continue;

    const p1 = map.get(p.player1_id);
    const isBye = Boolean(p.is_bye) || p.player2_id === null;

    if (isBye) {
      if (p1) {
        p1.byes += 1;
        p1.match_wins += 1;
        p1.match_points += 3;
        p1.matches_completed += 1;
        p1.game_wins += p.p1_wins > 0 ? p.p1_wins : 2;
        p1.game_losses += p.p2_wins;
        p1.game_draws += p.draws;
      }
      continue;
    }

    const p2 = p.player2_id !== null ? map.get(p.player2_id) : undefined;
    if (!p1 || !p2) continue;

    p1.matches_completed += 1;
    p2.matches_completed += 1;
    p1.opponents.push(p2.player_id);
    p2.opponents.push(p1.player_id);

    p1.game_wins += p.p1_wins;
    p1.game_losses += p.p2_wins;
    p1.game_draws += p.draws;

    p2.game_wins += p.p2_wins;
    p2.game_losses += p.p1_wins;
    p2.game_draws += p.draws;

    if (p.p1_wins > p.p2_wins) {
      p1.match_wins += 1;
      p1.match_points += 3;
      p2.match_losses += 1;
    } else if (p.p2_wins > p.p1_wins) {
      p2.match_wins += 1;
      p2.match_points += 3;
      p1.match_losses += 1;
    } else {
      p1.match_draws += 1;
      p2.match_draws += 1;
      p1.match_points += 1;
      p2.match_points += 1;
    }
  }
}

function finalizeStandings(
  map: Map<number, PlayerAccumulator>
): MtgStandingRow[] {
  const rows: MtgStandingRow[] = [];

  for (const acc of map.values()) {
    const gwRatio = getGameWinPct(acc);

    let omwRatio = 0;
    let ogwRatio = 0;

    if (acc.opponents.length > 0) {
      let omwSum = 0;
      let ogwSum = 0;
      for (const oppId of acc.opponents) {
        const opp = map.get(oppId);
        if (!opp) continue;
        const oppMwp = Math.max(FLOOR_PCT, getMatchWinPct(opp));
        const oppGwp = Math.max(FLOOR_PCT, getGameWinPct(opp));
        omwSum += oppMwp;
        ogwSum += oppGwp;
      }
      omwRatio = omwSum / acc.opponents.length;
      ogwRatio = ogwSum / acc.opponents.length;
    }

    rows.push({
      rank: 0,
      player_id: acc.player_id,
      name: acc.name,
      nickname: acc.nickname,
      seat_number: acc.seat_number,
      dropped: acc.dropped,
      match_points: acc.match_points,
      match_wins: acc.match_wins,
      match_losses: acc.match_losses,
      match_draws: acc.match_draws,
      byes: acc.byes,
      matches_completed: acc.matches_completed,
      game_wins: acc.game_wins,
      game_losses: acc.game_losses,
      game_draws: acc.game_draws,
      omw_pct: roundPct(omwRatio),
      gw_pct: roundPct(gwRatio),
      ogw_pct: roundPct(ogwRatio),
    });
  }

  rows.sort((a, b) => {
    if (b.match_points !== a.match_points) return b.match_points - a.match_points;
    if (b.omw_pct !== a.omw_pct) return b.omw_pct - a.omw_pct;
    if (b.gw_pct !== a.gw_pct) return b.gw_pct - a.gw_pct;
    if (b.ogw_pct !== a.ogw_pct) return b.ogw_pct - a.ogw_pct;
    return a.name.localeCompare(b.name, 'it');
  });

  rows.forEach((row, idx) => {
    row.rank = idx + 1;
  });

  return rows;
}

/**
 * Computes official MTG standings for a single event.
 * Order: Match Points -> OMW% (33% floor, excl. Byes) -> GW% -> OGW% (33% floor).
 */
export function computeEventStandings(
  players: StandingPlayerInput[],
  pairings: StandingPairingInput[]
): MtgStandingRow[] {
  const map = new Map<number, PlayerAccumulator>();
  for (const pl of players) {
    map.set(pl.player_id, {
      player_id: pl.player_id,
      name: pl.name,
      nickname: pl.nickname,
      seat_number: pl.seat_number ?? null,
      dropped: Boolean(pl.dropped),
      match_points: 0,
      match_wins: 0,
      match_losses: 0,
      match_draws: 0,
      byes: 0,
      matches_completed: 0,
      game_wins: 0,
      game_losses: 0,
      game_draws: 0,
      opponents: [],
    });
  }

  accumulatePairings(map, pairings);
  return finalizeStandings(map);
}

/**
 * Computes cumulative League standings across multiple events.
 */
export function computeLeagueStandings(
  eventsData: Array<{
    eventId: number;
    players: StandingPlayerInput[];
    pairings: StandingPairingInput[];
  }>
): MtgLeagueStandingRow[] {
  const map = new Map<number, PlayerAccumulator>();
  const eventsPlayedMap = new Map<number, Set<number>>();

  for (const ev of eventsData) {
    for (const pl of ev.players) {
      if (!map.has(pl.player_id)) {
        map.set(pl.player_id, {
          player_id: pl.player_id,
          name: pl.name,
          nickname: pl.nickname,
          seat_number: null,
          dropped: false,
          match_points: 0,
          match_wins: 0,
          match_losses: 0,
          match_draws: 0,
          byes: 0,
          matches_completed: 0,
          game_wins: 0,
          game_losses: 0,
          game_draws: 0,
          opponents: [],
        });
      }
      if (!eventsPlayedMap.has(pl.player_id)) {
        eventsPlayedMap.set(pl.player_id, new Set());
      }
      eventsPlayedMap.get(pl.player_id)!.add(ev.eventId);
    }

    accumulatePairings(map, ev.pairings);
  }

  const baseRows = finalizeStandings(map);
  return baseRows.map((row) => ({
    ...row,
    events_played: eventsPlayedMap.get(row.player_id)?.size ?? 0,
  }));
}
