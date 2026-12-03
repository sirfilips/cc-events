export interface EloCalculationResult {
  expected1: number;
  expected2: number;
  outcome1: number;
  outcome2: number;
  multiplier: number;
  k1: number;
  k2: number;
  p1After: number;
  p1Delta: number;
  p2After: number;
  p2Delta: number;
  isDraw: boolean;
}

export interface EloStakesPreview {
  current: EloCalculationResult;
  p1WinMin: EloCalculationResult;
  p1WinMax: EloCalculationResult;
  draw: EloCalculationResult;
  p2WinMin: EloCalculationResult;
  p2WinMax: EloCalculationResult;
}

/**
 * Calculates Warhammer Elo ratings with Margin of Victory (MoV).
 * - Expected probability: E_A = 1 / (1 + 10^((R_B - R_A)/400))
 * - Outcome S_A: 0.5 if |ΔP| <= 5, else 1 for higher score, 0 for lower score
 * - MoV Multiplier: M = 1 + 0.5 * (min(|ΔP|, 40) / 40)
 * - K-factor: 32 if matches_played < 10, else 20
 * - New rating: round(R_A + K * M * (S_A - E_A))
 */
export function calculateWarhammerElo(
  p1Rating: number,
  p1Matches: number,
  p1Score: number,
  p2Rating: number,
  p2Matches: number,
  p2Score: number
): EloCalculationResult {
  const expected1 = 1 / (1 + Math.pow(10, (p2Rating - p1Rating) / 400));
  const expected2 = 1 - expected1;

  const deltaPoints = Math.abs(p1Score - p2Score);
  const isDraw = deltaPoints <= 5;

  const outcome1 = isDraw ? 0.5 : p1Score > p2Score ? 1 : 0;
  const outcome2 = 1 - outcome1;

  const multiplier = 1 + 0.5 * (Math.min(deltaPoints, 40) / 40);

  const k1 = p1Matches < 10 ? 32 : 20;
  const k2 = p2Matches < 10 ? 32 : 20;

  const p1After = Math.round(p1Rating + k1 * multiplier * (outcome1 - expected1));
  const p2After = Math.round(p2Rating + k2 * multiplier * (outcome2 - expected2));

  return {
    expected1,
    expected2,
    outcome1,
    outcome2,
    multiplier,
    k1,
    k2,
    p1After,
    p1Delta: p1After - p1Rating,
    p2After,
    p2Delta: p2After - p2Rating,
    isDraw,
  };
}

/**
 * Returns live Elo stakes preview for an in-progress Warhammer match.
 */
export function computeEloStakesPreview(
  p1Rating: number,
  p1Matches: number,
  p2Rating: number,
  p2Matches: number,
  p1Score: number,
  p2Score: number
): EloStakesPreview {
  return {
    current: calculateWarhammerElo(p1Rating, p1Matches, p1Score, p2Rating, p2Matches, p2Score),
    p1WinMin: calculateWarhammerElo(p1Rating, p1Matches, 50, p2Rating, p2Matches, 44),
    p1WinMax: calculateWarhammerElo(p1Rating, p1Matches, 90, p2Rating, p2Matches, 50),
    draw: calculateWarhammerElo(p1Rating, p1Matches, 50, p2Rating, p2Matches, 50),
    p2WinMin: calculateWarhammerElo(p1Rating, p1Matches, 44, p2Rating, p2Matches, 50),
    p2WinMax: calculateWarhammerElo(p1Rating, p1Matches, 50, p2Rating, p2Matches, 90),
  };
}
