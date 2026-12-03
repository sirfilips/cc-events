from __future__ import annotations

import math


def _js_round(val: float) -> int:
    """Matches JavaScript Math.round() half-towards-+infinity behavior."""
    return int(math.floor(val + 0.5))


def calculate_warhammer_elo(
    p1_rating: int,
    p1_matches: int,
    p1_score: int,
    p2_rating: int,
    p2_matches: int,
    p2_score: int,
) -> dict:
    """
    Calculates Warhammer Elo ratings with Margin of Victory (MoV).
    - Expected probability: E_A = 1 / (1 + 10^((R_B - R_A)/400))
    - Outcome S_A: 0.5 if |dP| <= 5, else 1 for higher score, 0 for lower score
    - MoV Multiplier: M = 1 + 0.5 * (min(|dP|, 40) / 40)
    - K-factor: 32 if matches_played < 10, else 20
    - New rating: round(R_A + K * M * (S_A - E_A))
    """
    expected1 = 1.0 / (1.0 + math.pow(10.0, (p2_rating - p1_rating) / 400.0))
    expected2 = 1.0 - expected1

    delta_points = abs(p1_score - p2_score)
    is_draw = delta_points <= 5

    outcome1 = 0.5 if is_draw else (1.0 if p1_score > p2_score else 0.0)
    outcome2 = 1.0 - outcome1

    multiplier = 1.0 + 0.5 * (min(delta_points, 40) / 40.0)

    k1 = 32 if p1_matches < 10 else 20
    k2 = 32 if p2_matches < 10 else 20

    p1_after = _js_round(p1_rating + k1 * multiplier * (outcome1 - expected1))
    p2_after = _js_round(p2_rating + k2 * multiplier * (outcome2 - expected2))

    return {
        "expected1": expected1,
        "expected2": expected2,
        "outcome1": outcome1,
        "outcome2": outcome2,
        "multiplier": multiplier,
        "k1": k1,
        "k2": k2,
        "p1After": p1_after,
        "p1Delta": p1_after - p1_rating,
        "p2After": p2_after,
        "p2Delta": p2_after - p2_rating,
        "isDraw": is_draw,
    }


def compute_elo_stakes_preview(
    p1_rating: int,
    p1_matches: int,
    p2_rating: int,
    p2_matches: int,
    p1_score: int,
    p2_score: int,
) -> dict:
    """Returns live Elo stakes preview for an in-progress Warhammer match."""
    return {
        "current": calculate_warhammer_elo(
            p1_rating, p1_matches, p1_score, p2_rating, p2_matches, p2_score
        ),
        "p1WinMin": calculate_warhammer_elo(
            p1_rating, p1_matches, 50, p2_rating, p2_matches, 44
        ),
        "p1WinMax": calculate_warhammer_elo(
            p1_rating, p1_matches, 90, p2_rating, p2_matches, 50
        ),
        "draw": calculate_warhammer_elo(
            p1_rating, p1_matches, 50, p2_rating, p2_matches, 50
        ),
        "p2WinMin": calculate_warhammer_elo(
            p1_rating, p1_matches, 44, p2_rating, p2_matches, 50
        ),
        "p2WinMax": calculate_warhammer_elo(
            p1_rating, p1_matches, 50, p2_rating, p2_matches, 90
        ),
    }
