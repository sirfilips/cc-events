from __future__ import annotations

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.elo import calculate_warhammer_elo
from app.services.mtg_standings import compute_event_standings
from app.services.mtg_swiss import (
    assign_random_seats,
    calculate_recommended_rounds,
    generate_pod_round1_pairings,
    generate_swiss_pairings,
)
from app.services.state import RoomTimerManager


def test_elo_mov_calculations():
    # Equal 1500 vs 1500, P1 < 10 matches (K=32), win by 40+ -> M=1.5, E=0.5, S=1 -> +24
    res = calculate_warhammer_elo(1500, 0, 90, 1500, 0, 45)
    assert res["isDraw"] is False
    assert res["multiplier"] == 1.5
    assert res["k1"] == 32
    assert res["p1Delta"] == 24
    assert res["p2Delta"] == -24

    # Draw when |dP| <= 5
    draw_res = calculate_warhammer_elo(1600, 15, 72, 1400, 5, 67)
    assert draw_res["isDraw"] is True
    assert draw_res["outcome1"] == 0.5
    assert draw_res["outcome2"] == 0.5
    assert draw_res["k1"] == 20
    assert draw_res["k2"] == 32
    assert draw_res["p1Delta"] < 0
    assert draw_res["p2Delta"] > 0

    # MoV cap at 40
    cap_res = calculate_warhammer_elo(1500, 12, 95, 1500, 12, 20)
    assert cap_res["multiplier"] == 1.5
    assert cap_res["p1Delta"] == 15


def test_pod_seating_and_round1():
    ids = [1, 2, 3, 4, 5, 6, 7, 8]
    seats = assign_random_seats(ids)
    assert len(seats) == 8
    assert len({s["seat_number"] for s in seats}) == 8

    ordered = [{"player_id": i, "seat_number": i} for i in ids]
    r1_even = generate_pod_round1_pairings(ordered)
    assert [[p["player1_id"], p["player2_id"]] for p in r1_even] == [
        [1, 5],
        [2, 6],
        [3, 7],
        [4, 8],
    ]

    r1_odd = generate_pod_round1_pairings(ordered[:7])
    assert len(r1_odd) == 4
    bye = next(p for p in r1_odd if p["is_bye"])
    assert bye["player1_id"] == 7 and bye["p1_wins"] == 2
    assert [
        [p["player1_id"], p["player2_id"]] for p in r1_odd if not p["is_bye"]
    ] == [[1, 4], [2, 5], [3, 6]]


def test_swiss_backtracking_and_bye():
    standings = [
        {"player_id": 1, "match_points": 6},
        {"player_id": 2, "match_points": 6},
        {"player_id": 3, "match_points": 3},
        {"player_id": 4, "match_points": 3},
        {"player_id": 5, "match_points": 0},
        {"player_id": 6, "match_points": 0},
    ]
    prev_pairings = [
        {"player1_id": 1, "player2_id": 2, "is_bye": 0},
        {"player1_id": 1, "player2_id": 3, "is_bye": 0},
        {"player1_id": 2, "player2_id": 4, "is_bye": 0},
        {"player1_id": 3, "player2_id": 5, "is_bye": 0},
        {"player1_id": 4, "player2_id": 6, "is_bye": 0},
        {"player1_id": 5, "player2_id": 6, "is_bye": 0},
    ]
    prev_set = {
        (p["player1_id"], p["player2_id"]) for p in prev_pairings
    } | {(p["player2_id"], p["player1_id"]) for p in prev_pairings}

    swiss = generate_swiss_pairings(
        [1, 2, 3, 4, 5, 6], standings, prev_pairings, lambda: 0.1
    )
    assert swiss["rematchForced"] is False
    assert len(swiss["pairings"]) == 3
    for pr in swiss["pairings"]:
        assert (pr["player1_id"], pr["player2_id"]) not in prev_set

    # Lowest-point non-repeat Bye (5 players: #5 has 0 pts + prior Bye, #4 has 1 pt -> #4 gets Bye)
    odd_standings = [
        {**s, "match_points": 1} if s["player_id"] == 4 else s
        for s in standings[:5]
    ]
    swiss_odd = generate_swiss_pairings(
        [1, 2, 3, 4, 5],
        odd_standings,
        [{"player1_id": 5, "player2_id": None, "is_bye": 1}],
    )
    bye_row = next(p for p in swiss_odd["pairings"] if p["is_bye"])
    assert bye_row["player1_id"] == 4


def test_mtg_tiebreakers():
    players = [
        {"player_id": i, "name": n, "nickname": ""}
        for i, n in [(1, "Alice"), (2, "Bob"), (3, "Carol"), (4, "Dave")]
    ]
    pairings = [
        {"player1_id": 1, "player2_id": 2, "p1_wins": 2, "p2_wins": 0, "draws": 0, "is_bye": 0, "status": "completed"},
        {"player1_id": 3, "player2_id": 4, "p1_wins": 2, "p2_wins": 1, "draws": 0, "is_bye": 0, "status": "completed"},
        {"player1_id": 1, "player2_id": 3, "p1_wins": 2, "p2_wins": 1, "draws": 0, "is_bye": 0, "status": "completed"},
        {"player1_id": 2, "player2_id": 4, "p1_wins": 0, "p2_wins": 2, "draws": 0, "is_bye": 0, "status": "completed"},
    ]
    rows = compute_event_standings(players, pairings)
    assert rows[0]["player_id"] == 1
    assert rows[0]["match_points"] == 6
    assert rows[0]["omw_pct"] == 41.5
    assert rows[0]["gw_pct"] == 80.0

    bye_pairings = [
        {"player1_id": 1, "player2_id": None, "p1_wins": 2, "p2_wins": 0, "draws": 0, "is_bye": 1, "status": "completed"},
        {"player1_id": 2, "player2_id": 3, "p1_wins": 2, "p2_wins": 0, "draws": 0, "is_bye": 0, "status": "completed"},
    ]
    bye_rows = compute_event_standings(players[:3], bye_pairings)
    alice = next(r for r in bye_rows if r["player_id"] == 1)
    assert alice["match_points"] == 3
    assert alice["omw_pct"] == 0.0


def test_timer_overtime_count_up(monkeypatch):
    fake_now = [1000.0]
    monkeypatch.setattr(time, "time", lambda: fake_now[0])

    mgr = RoomTimerManager(1)  # 60s
    mgr.start()
    fake_now[0] += 65.0
    st = mgr.get_public_state()
    assert st["remainingSeconds"] == -5
    assert st["isRunning"] is True

    paused = mgr.pause()
    assert paused["remainingSeconds"] == -5
    assert paused["isRunning"] is False

    mgr.start()
    fake_now[0] += 10.0
    assert mgr.get_public_state()["remainingSeconds"] == -15

    reset = mgr.reset()
    assert reset["remainingSeconds"] == 60
    assert reset["isRunning"] is False


def test_recommended_rounds_powers_of_two():
    cases = [
        (2, 3),
        (4, 3),
        (7, 3),
        (8, 4),
        (9, 4),
        (16, 4),
        (17, 5),
        (32, 5),
        (33, 6),
        (64, 6),
        (65, 7),
        (128, 7),
    ]
    for player_count, expected in cases:
        assert calculate_recommended_rounds(player_count) == expected
