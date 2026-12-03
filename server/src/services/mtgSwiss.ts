import { MtgStandingRow } from './mtgStandings';

export interface GeneratedPairing {
  table_number: number;
  player1_id: number;
  player2_id: number | null;
  p1_wins: number;
  p2_wins: number;
  draws: number;
  is_bye: boolean;
  status: 'pending' | 'completed';
}

export interface SwissPairingResult {
  pairings: GeneratedPairing[];
  rematchForced: boolean;
}

export interface PreviousPairingInfo {
  player1_id: number;
  player2_id: number | null;
  is_bye: number | boolean;
}

/**
 * Computes standard MTG Swiss round count from player count:
 * <= 7 -> 3, 8..16 -> 4, 17..32 -> 5, 33..64 -> 6, 65..128 -> 7, ...
 */
export function calculateRecommendedRounds(playerCount: number): number {
  if (playerCount <= 7) return 3;
  if (playerCount === 8) return 4;
  return 32 - Math.clz32(playerCount - 1);
}

function shuffleInPlace<T>(items: T[], rng: () => number = Math.random): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * Assigns random pod seats 1..N using Fisher-Yates shuffle.
 */
export function assignRandomSeats(
  playerIds: number[],
  rng: () => number = Math.random
): Array<{ player_id: number; seat_number: number }> {
  const shuffled = shuffleInPlace([...playerIds], rng);
  return shuffled.map((player_id, idx) => ({
    player_id,
    seat_number: idx + 1,
  }));
}

/**
 * Generates Round 1 cross-pod pairings for Draft & Cube:
 * - Players sorted by seat_number 1..N.
 * - If N is odd, the last seat gets a Bye (2-0) and the remaining M = N - 1 pair i vs i + M/2.
 * - If N is even, pair i vs i + N/2 for i = 0..N/2 - 1.
 */
export function generatePodRound1Pairings(
  seatedPlayers: Array<{ player_id: number; seat_number: number }>
): GeneratedPairing[] {
  const ordered = [...seatedPlayers].sort((a, b) => a.seat_number - b.seat_number);
  const pairings: GeneratedPairing[] = [];

  let byePlayerId: number | null = null;
  let pool = ordered;
  if (ordered.length % 2 === 1) {
    byePlayerId = ordered[ordered.length - 1].player_id;
    pool = ordered.slice(0, ordered.length - 1);
  }

  const half = pool.length / 2;
  for (let i = 0; i < half; i++) {
    pairings.push({
      table_number: i + 1,
      player1_id: pool[i].player_id,
      player2_id: pool[i + half].player_id,
      p1_wins: 0,
      p2_wins: 0,
      draws: 0,
      is_bye: false,
      status: 'pending',
    });
  }

  if (byePlayerId !== null) {
    pairings.push({
      table_number: pairings.length + 1,
      player1_id: byePlayerId,
      player2_id: null,
      p1_wins: 2,
      p2_wins: 0,
      draws: 0,
      is_bye: true,
      status: 'completed',
    });
  }

  return pairings;
}

/**
 * Generates Round 1 pairings for Constructed (random pairing + random Bye if odd).
 */
export function generateConstructedRound1Pairings(
  playerIds: number[],
  rng: () => number = Math.random
): GeneratedPairing[] {
  const shuffled = shuffleInPlace([...playerIds], rng);
  const pairings: GeneratedPairing[] = [];

  let byePlayerId: number | null = null;
  if (shuffled.length % 2 === 1) {
    byePlayerId = shuffled.pop()!;
  }

  for (let i = 0; i < shuffled.length; i += 2) {
    pairings.push({
      table_number: pairings.length + 1,
      player1_id: shuffled[i],
      player2_id: shuffled[i + 1],
      p1_wins: 0,
      p2_wins: 0,
      draws: 0,
      is_bye: false,
      status: 'pending',
    });
  }

  if (byePlayerId !== null) {
    pairings.push({
      table_number: pairings.length + 1,
      player1_id: byePlayerId,
      player2_id: null,
      p1_wins: 2,
      p2_wins: 0,
      draws: 0,
      is_bye: true,
      status: 'completed',
    });
  }

  return pairings;
}

/**
 * Generates 1v1 Swiss pairings avoiding rematches via backtracking.
 * - Odd player count: assigns Bye (2-0, 3 pts) to the lowest-scoring active player without a prior Bye.
 * - Matches players by closest Match Points descending, using backtracking if greedy hits a rematch.
 */
export function generateSwissPairings(
  activePlayerIds: number[],
  standings: MtgStandingRow[],
  previousPairings: PreviousPairingInfo[],
  rng: () => number = Math.random
): SwissPairingResult {
  const standingsById = new Map<number, MtgStandingRow>();
  for (const row of standings) {
    standingsById.set(row.player_id, row);
  }

  const playedOpponents = new Map<number, Set<number>>();
  const byeCount = new Map<number, number>();
  for (const pid of activePlayerIds) {
    playedOpponents.set(pid, new Set());
    byeCount.set(pid, 0);
  }

  for (const prev of previousPairings) {
    const isBye = Boolean(prev.is_bye) || prev.player2_id === null;
    if (isBye) {
      byeCount.set(prev.player1_id, (byeCount.get(prev.player1_id) ?? 0) + 1);
    } else if (prev.player2_id !== null) {
      playedOpponents.get(prev.player1_id)?.add(prev.player2_id);
      playedOpponents.get(prev.player2_id)?.add(prev.player1_id);
    }
  }

  const getPoints = (pid: number): number =>
    standingsById.get(pid)?.match_points ?? 0;

  let byePlayerId: number | null = null;
  let poolIds = [...activePlayerIds];

  if (poolIds.length % 2 === 1) {
    const candidates = [...poolIds];
    shuffleInPlace(candidates, rng);
    candidates.sort((a, b) => {
      const aHadBye = (byeCount.get(a) ?? 0) > 0 ? 1 : 0;
      const bHadBye = (byeCount.get(b) ?? 0) > 0 ? 1 : 0;
      if (aHadBye !== bHadBye) return aHadBye - bHadBye;
      const aByes = byeCount.get(a) ?? 0;
      const bByes = byeCount.get(b) ?? 0;
      if (aByes !== bByes) return aByes - bByes;
      return getPoints(a) - getPoints(b);
    });
    byePlayerId = candidates[0];
    poolIds = poolIds.filter((id) => id !== byePlayerId);
  }

  // Group by match_points descending, shuffling within identical score brackets
  const pointsBuckets = new Map<number, number[]>();
  for (const pid of poolIds) {
    const pts = getPoints(pid);
    if (!pointsBuckets.has(pts)) pointsBuckets.set(pts, []);
    pointsBuckets.get(pts)!.push(pid);
  }

  const sortedPoints = Array.from(pointsBuckets.keys()).sort((a, b) => b - a);
  const orderedPool: number[] = [];
  for (const pts of sortedPoints) {
    const bucket = pointsBuckets.get(pts)!;
    shuffleInPlace(bucket, rng);
    orderedPool.push(...bucket);
  }

  // Backtracking solver without rematches
  const MAX_NODES = 50000;
  let visitedNodes = 0;

  function solveNoRematch(remaining: number[]): Array<[number, number]> | null {
    if (remaining.length === 0) return [];
    if (visitedNodes >= MAX_NODES) return null;
    visitedNodes += 1;

    const first = remaining[0];
    const rest = remaining.slice(1);
    const firstPts = getPoints(first);
    const firstPlayed = playedOpponents.get(first)!;

    const candidates = rest
      .map((opp, idx) => ({
        opp,
        idx,
        diff: Math.abs(firstPts - getPoints(opp)),
      }))
      .filter((c) => !firstPlayed.has(c.opp))
      .sort((a, b) => a.diff - b.diff || a.idx - b.idx);

    for (const cand of candidates) {
      const nextRemaining = rest.filter((_, i) => i !== cand.idx);
      const subResult = solveNoRematch(nextRemaining);
      if (subResult !== null) {
        return [[first, cand.opp], ...subResult];
      }
    }

    return null;
  }

  let pairs = solveNoRematch(orderedPool);
  let rematchForced = false;

  if (pairs === null) {
    // Fallback if zero-rematch pairing is mathematically impossible
    rematchForced = true;
    const remaining = [...orderedPool];
    pairs = [];
    while (remaining.length >= 2) {
      const first = remaining.shift()!;
      const firstPts = getPoints(first);
      const firstPlayed = playedOpponents.get(first)!;

      let bestIdx = 0;
      let bestScore = Number.POSITIVE_INFINITY;
      for (let i = 0; i < remaining.length; i++) {
        const opp = remaining[i];
        const rematchPenalty = firstPlayed.has(opp) ? 10000 : 0;
        const diff = Math.abs(firstPts - getPoints(opp));
        const score = rematchPenalty + diff;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      const [chosen] = remaining.splice(bestIdx, 1);
      pairs.push([first, chosen]);
    }
  }

  // Order tables by highest combined match points descending
  pairs.sort((a, b) => {
    const sumA = getPoints(a[0]) + getPoints(a[1]);
    const sumB = getPoints(b[0]) + getPoints(b[1]);
    if (sumB !== sumA) return sumB - sumA;
    const maxA = Math.max(getPoints(a[0]), getPoints(a[1]));
    const maxB = Math.max(getPoints(b[0]), getPoints(b[1]));
    return maxB - maxA;
  });

  const pairings: GeneratedPairing[] = pairs.map(([p1, p2], idx) => ({
    table_number: idx + 1,
    player1_id: p1,
    player2_id: p2,
    p1_wins: 0,
    p2_wins: 0,
    draws: 0,
    is_bye: false,
    status: 'pending',
  }));

  if (byePlayerId !== null) {
    pairings.push({
      table_number: pairings.length + 1,
      player1_id: byePlayerId,
      player2_id: null,
      p1_wins: 2,
      p2_wins: 0,
      draws: 0,
      is_bye: true,
      status: 'completed',
    });
  }

  return { pairings, rematchForced };
}
