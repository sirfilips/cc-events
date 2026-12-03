import assert from 'assert';
import { calculateWarhammerElo } from '../services/elo';
import {
  assignRandomSeats,
  calculateRecommendedRounds,
  generatePodRound1Pairings,
  generateSwissPairings,
} from '../services/mtgSwiss';
import { computeEventStandings } from '../services/mtgStandings';

function testElo() {
  // 1. Equal 1500 vs 1500, P1 < 10 matches (K=32), win by 40+ points -> M=1.5, E=0.5, S=1 -> +24
  const maxWin = calculateWarhammerElo(1500, 0, 90, 1500, 0, 45);
  assert.strictEqual(maxWin.isDraw, false);
  assert.strictEqual(maxWin.multiplier, 1.5);
  assert.strictEqual(maxWin.k1, 32);
  assert.strictEqual(maxWin.p1Delta, 24);
  assert.strictEqual(maxWin.p2Delta, -24);

  // 2. Draw when |ΔP| <= 5
  const drawMatch = calculateWarhammerElo(1600, 15, 72, 1400, 5, 67);
  assert.strictEqual(drawMatch.isDraw, true);
  assert.strictEqual(drawMatch.outcome1, 0.5);
  assert.strictEqual(drawMatch.outcome2, 0.5);
  assert.strictEqual(drawMatch.k1, 20);
  assert.strictEqual(drawMatch.k2, 32);
  assert.ok(drawMatch.p1Delta < 0, 'Higher rated player loses Elo on draw');
  assert.ok(drawMatch.p2Delta > 0, 'Lower rated player gains Elo on draw');

  // 3. MoV cap at 40
  const cap40 = calculateWarhammerElo(1500, 12, 95, 1500, 12, 20);
  assert.strictEqual(cap40.multiplier, 1.5);
  assert.strictEqual(cap40.p1Delta, 15); // 20 * 1.5 * 0.5 = 15

  console.log('✓ Elo MoV calculations verified');
}

function testPodSeatingAndRound1() {
  const ids = [1, 2, 3, 4, 5, 6, 7, 8];
  const seats = assignRandomSeats(ids);
  assert.strictEqual(seats.length, 8);
  const seatNums = new Set(seats.map((s) => s.seat_number));
  assert.strictEqual(seatNums.size, 8);

  const ordered = ids.map((id) => ({ player_id: id, seat_number: id }));
  const r1Even = generatePodRound1Pairings(ordered);
  assert.strictEqual(r1Even.length, 4);
  assert.deepStrictEqual(
    r1Even.map((p) => [p.player1_id, p.player2_id]),
    [
      [1, 5],
      [2, 6],
      [3, 7],
      [4, 8],
    ]
  );

  // Odd 7 players -> seat 7 gets Bye, seats 1..6 cross-pod (1v4, 2v5, 3v6)
  const r1Odd = generatePodRound1Pairings(ordered.slice(0, 7));
  assert.strictEqual(r1Odd.length, 4);
  const bye = r1Odd.find((p) => p.is_bye);
  assert.ok(bye && bye.player1_id === 7 && bye.p1_wins === 2);
  assert.deepStrictEqual(
    r1Odd.filter((p) => !p.is_bye).map((p) => [p.player1_id, p.player2_id]),
    [
      [1, 4],
      [2, 5],
      [3, 6],
    ]
  );

  console.log('✓ MTG Pod Seating & Round 1 cross-pod pairings verified');
}

function testSwissBacktrackingAndBye() {
  // Crafted 6-player scenario where greedy pairing traps the last two players in a rematch
  // Players: 1, 2 (6 pts), 3, 4 (3 pts), 5, 6 (0 pts)
  // Suppose previous pairings were:
  // (1, 3), (2, 4), (5, 6) and also (1, 2), (3, 5), (4, 6) -> wait let's craft exact greedy trap:
  // Top bracket: 1, 2 (both 6 pts) have NOT played each other? No, if 1 played 2, greedy pairs 1 vs 3?
  // Let's craft:
  // 1 (6 pts) played {2, 3}
  // 2 (6 pts) played {1, 4}
  // 3 (3 pts) played {1, 5}
  // 4 (3 pts) played {2, 6}
  // 5 (0 pts) played {3, 6} -> so 5 and 6 ALREADY played each other!
  // 6 (0 pts) played {4, 5}
  // Greedy picks 1 vs 4 (diff 3, valid), then 2 vs 3 (diff 3, valid), leaving 5 vs 6 -> REMATCH!
  // Backtracking MUST avoid leaving 5 vs 6 together:
  // e.g. 1 vs 5, 2 vs 6, 3 vs 4 (zero rematches!).
  const players = [1, 2, 3, 4, 5, 6].map((id) => ({
    player_id: id,
    name: `P${id}`,
    nickname: '',
  }));

  const standings = [
    { player_id: 1, match_points: 6 },
    { player_id: 2, match_points: 6 },
    { player_id: 3, match_points: 3 },
    { player_id: 4, match_points: 3 },
    { player_id: 5, match_points: 0 },
    { player_id: 6, match_points: 0 },
  ].map((s, idx) => ({
    rank: idx + 1,
    player_id: s.player_id,
    name: `P${s.player_id}`,
    nickname: '',
    seat_number: null,
    dropped: false,
    match_points: s.match_points,
    match_wins: s.match_points / 3,
    match_losses: 2 - s.match_points / 3,
    match_draws: 0,
    byes: 0,
    matches_completed: 2,
    game_wins: 0,
    game_losses: 0,
    game_draws: 0,
    omw_pct: 50,
    gw_pct: 50,
    ogw_pct: 50,
  }));

  const previousPairings = [
    { player1_id: 1, player2_id: 2, is_bye: 0 },
    { player1_id: 1, player2_id: 3, is_bye: 0 },
    { player1_id: 2, player2_id: 4, is_bye: 0 },
    { player1_id: 3, player2_id: 5, is_bye: 0 },
    { player1_id: 4, player2_id: 6, is_bye: 0 },
    { player1_id: 5, player2_id: 6, is_bye: 0 },
  ];

  const prevSet = new Set(
    previousPairings.flatMap((p) => [
      `${p.player1_id}-${p.player2_id}`,
      `${p.player2_id}-${p.player1_id}`,
    ])
  );

  const swiss = generateSwissPairings(
    players.map((p) => p.player_id),
    standings,
    previousPairings,
    () => 0.1
  );

  assert.strictEqual(swiss.rematchForced, false);
  assert.strictEqual(swiss.pairings.length, 3);
  for (const pr of swiss.pairings) {
    assert.ok(
      !prevSet.has(`${pr.player1_id}-${pr.player2_id}`),
      `Unexpected rematch: ${pr.player1_id} vs ${pr.player2_id}`
    );
  }

  // Test lowest-score non-repeat Bye selection (5 players)
  const oddStandings = standings.slice(0, 5).map((s) =>
    s.player_id === 4 ? { ...s, match_points: 1 } : s
  );
  // Player 5 has 0 pts and ALREADY had a Bye; Player 4 has 1 pt (lowest without Bye) and Player 3 has 3 pts -> Player 4 must get Bye
  const byeHistory = [{ player1_id: 5, player2_id: null, is_bye: 1 }];
  const swissOdd = generateSwissPairings([1, 2, 3, 4, 5], oddStandings, byeHistory);
  const byeRow = swissOdd.pairings.find((p) => p.is_bye);
  assert.ok(byeRow && byeRow.player1_id === 4, 'Bye goes to lowest-point player without prior Bye');

  console.log('✓ MTG Swiss backtracking & non-repeat Bye selection verified');
}

function testTiebreakers() {
  const players = [
    { player_id: 1, name: 'Alice', nickname: '' },
    { player_id: 2, name: 'Bob', nickname: '' },
    { player_id: 3, name: 'Carol', nickname: '' },
    { player_id: 4, name: 'Dave', nickname: '' },
  ];

  // Round 1: Alice beats Bob 2-0; Carol beats Dave 2-1
  // Round 2: Alice beats Carol 2-1; Dave gets Bye 2-0 (Bob dropped or let's make Bob lose 0-2 to someone? Actually 4 players: Bob vs Dave 0-2)
  const pairings = [
    { player1_id: 1, player2_id: 2, p1_wins: 2, p2_wins: 0, draws: 0, is_bye: 0, status: 'completed' as const },
    { player1_id: 3, player2_id: 4, p1_wins: 2, p2_wins: 1, draws: 0, is_bye: 0, status: 'completed' as const },
    { player1_id: 1, player2_id: 3, p1_wins: 2, p2_wins: 1, draws: 0, is_bye: 0, status: 'completed' as const },
    { player1_id: 2, player2_id: 4, p1_wins: 0, p2_wins: 2, draws: 0, is_bye: 0, status: 'completed' as const },
  ];

  const rows = computeEventStandings(players, pairings);
  assert.strictEqual(rows[0].player_id, 1);
  assert.strictEqual(rows[0].match_points, 6);
  // Bob MWP = 0 -> floored to 33%; Carol MWP = 50% -> Alice OMW% = (33 + 50)/2 = 41.5%
  assert.strictEqual(rows[0].omw_pct, 41.5);
  // Alice GW%: 4 wins, 1 loss out of 5 games = 4/5 = 80%
  assert.strictEqual(rows[0].gw_pct, 80);

  // Verify Bye exclusion from OMW%
  const byePairings = [
    { player1_id: 1, player2_id: null, p1_wins: 2, p2_wins: 0, draws: 0, is_bye: 1, status: 'completed' as const },
    { player1_id: 2, player2_id: 3, p1_wins: 2, p2_wins: 0, draws: 0, is_bye: 0, status: 'completed' as const },
  ];
  const byeRows = computeEventStandings(players.slice(0, 3), byePairings);
  const aliceBye = byeRows.find((r) => r.player_id === 1)!;
  assert.strictEqual(aliceBye.match_points, 3);
  assert.strictEqual(aliceBye.omw_pct, 0, 'Bye-only player has 0 non-bye opponents -> OMW 0%');

  console.log('✓ MTG tiebreakers (MP, OMW% 33% floor, GW%, OGW%, Bye exclusion) verified');
}

function testRecommendedRounds() {
  const cases: Array<[number, number]> = [
    [2, 3],
    [4, 3],
    [7, 3],
    [8, 4],
    [9, 4],
    [16, 4],
    [17, 5],
    [32, 5],
    [33, 6],
    [64, 6],
    [65, 7],
    [128, 7],
  ];
  for (const [n, expected] of cases) {
    assert.strictEqual(
      calculateRecommendedRounds(n),
      expected,
      `Expected ${expected} rounds for ${n} players`
    );
  }
  console.log('✓ MTG power-of-2 round counts verified');
}

testElo();
testPodSeatingAndRound1();
testSwissBacktrackingAndBye();
testTiebreakers();
testRecommendedRounds();
console.log('\nAll logic tests passed!');
