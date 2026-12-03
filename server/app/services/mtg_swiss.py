from __future__ import annotations

import random
from typing import Callable


def calculate_recommended_rounds(player_count: int) -> int:
    """
    Computes standard MTG Swiss round count from player count:
    <= 7 -> 3, 8..16 -> 4, 17..32 -> 5, 33..64 -> 6, 65..128 -> 7, ...
    """
    if player_count <= 7:
        return 3
    if player_count == 8:
        return 4
    return (player_count - 1).bit_length()


def _shuffle_in_place(items: list, rng: Callable[[], float] = random.random) -> list:
    for i in range(len(items) - 1, 0, -1):
        j = int(rng() * (i + 1))
        items[i], items[j] = items[j], items[i]
    return items


def assign_random_seats(
    player_ids: list[int], rng: Callable[[], float] = random.random
) -> list[dict]:
    """Assigns random pod seats 1..N using Fisher-Yates shuffle."""
    shuffled = _shuffle_in_place(list(player_ids), rng)
    return [
        {"player_id": pid, "seat_number": idx + 1}
        for idx, pid in enumerate(shuffled)
    ]


def generate_pod_round1_pairings(seated_players: list[dict]) -> list[dict]:
    """
    Generates Round 1 cross-pod pairings for Draft & Cube:
    - Players sorted by seat_number 1..N.
    - If N is odd, the last seat gets a Bye (2-0) and the remaining M = N - 1 pair i vs i + M//2.
    - If N is even, pair i vs i + N//2 for i = 0..N//2 - 1.
    """
    ordered = sorted(seated_players, key=lambda p: p["seat_number"])
    pairings: list[dict] = []

    bye_player_id: int | None = None
    pool = ordered
    if len(ordered) % 2 == 1:
        bye_player_id = ordered[-1]["player_id"]
        pool = ordered[:-1]

    half = len(pool) // 2
    for i in range(half):
        pairings.append(
            {
                "table_number": i + 1,
                "player1_id": pool[i]["player_id"],
                "player2_id": pool[i + half]["player_id"],
                "p1_wins": 0,
                "p2_wins": 0,
                "draws": 0,
                "is_bye": False,
                "status": "pending",
            }
        )

    if bye_player_id is not None:
        pairings.append(
            {
                "table_number": len(pairings) + 1,
                "player1_id": bye_player_id,
                "player2_id": None,
                "p1_wins": 2,
                "p2_wins": 0,
                "draws": 0,
                "is_bye": True,
                "status": "completed",
            }
        )

    return pairings


def generate_constructed_round1_pairings(
    player_ids: list[int], rng: Callable[[], float] = random.random
) -> list[dict]:
    """Generates Round 1 pairings for Constructed (random pairing + random Bye if odd)."""
    shuffled = _shuffle_in_place(list(player_ids), rng)
    pairings: list[dict] = []

    bye_player_id: int | None = None
    if len(shuffled) % 2 == 1:
        bye_player_id = shuffled.pop()

    for i in range(0, len(shuffled), 2):
        pairings.append(
            {
                "table_number": len(pairings) + 1,
                "player1_id": shuffled[i],
                "player2_id": shuffled[i + 1],
                "p1_wins": 0,
                "p2_wins": 0,
                "draws": 0,
                "is_bye": False,
                "status": "pending",
            }
        )

    if bye_player_id is not None:
        pairings.append(
            {
                "table_number": len(pairings) + 1,
                "player1_id": bye_player_id,
                "player2_id": None,
                "p1_wins": 2,
                "p2_wins": 0,
                "draws": 0,
                "is_bye": True,
                "status": "completed",
            }
        )

    return pairings


def generate_swiss_pairings(
    active_player_ids: list[int],
    standings: list[dict],
    previous_pairings: list[dict],
    rng: Callable[[], float] = random.random,
) -> dict:
    """
    Generates 1v1 Swiss pairings avoiding rematches via backtracking.
    - Odd player count: assigns Bye (2-0, 3 pts) to the lowest-scoring active player without a prior Bye.
    - Matches players by closest Match Points descending, using backtracking if greedy hits a rematch.
    """
    standings_by_id = {int(row["player_id"]): row for row in standings}
    played_opponents: dict[int, set[int]] = {pid: set() for pid in active_player_ids}
    bye_count: dict[int, int] = {pid: 0 for pid in active_player_ids}

    for prev in previous_pairings:
        p1_id = int(prev["player1_id"])
        p2_id = prev.get("player2_id")
        is_bye = bool(prev.get("is_bye")) or p2_id is None
        if is_bye:
            if p1_id in bye_count:
                bye_count[p1_id] += 1
        elif p2_id is not None:
            p2_int = int(p2_id)
            if p1_id in played_opponents:
                played_opponents[p1_id].add(p2_int)
            if p2_int in played_opponents:
                played_opponents[p2_int].add(p1_id)

    def get_points(pid: int) -> int:
        row = standings_by_id.get(pid)
        return int(row["match_points"]) if row is not None else 0

    bye_player_id: int | None = None
    pool_ids = list(active_player_ids)

    if len(pool_ids) % 2 == 1:
        candidates = list(pool_ids)
        _shuffle_in_place(candidates, rng)
        candidates.sort(
            key=lambda pid: (
                1 if bye_count.get(pid, 0) > 0 else 0,
                bye_count.get(pid, 0),
                get_points(pid),
            )
        )
        bye_player_id = candidates[0]
        pool_ids = [pid for pid in pool_ids if pid != bye_player_id]

    points_buckets: dict[int, list[int]] = {}
    for pid in pool_ids:
        pts = get_points(pid)
        points_buckets.setdefault(pts, []).append(pid)

    ordered_pool: list[int] = []
    for pts in sorted(points_buckets.keys(), reverse=True):
        bucket = points_buckets[pts]
        _shuffle_in_place(bucket, rng)
        ordered_pool.extend(bucket)

    max_nodes = 50000
    visited_nodes = 0

    def solve_no_rematch(remaining: list[int]) -> list[tuple[int, int]] | None:
        nonlocal visited_nodes
        if not remaining:
            return []
        if visited_nodes >= max_nodes:
            return None
        visited_nodes += 1

        first = remaining[0]
        rest = remaining[1:]
        first_pts = get_points(first)
        first_played = played_opponents[first]

        candidates = [
            (abs(first_pts - get_points(opp)), idx, opp)
            for idx, opp in enumerate(rest)
            if opp not in first_played
        ]
        candidates.sort(key=lambda c: (c[0], c[1]))

        for _, idx, opp in candidates:
            next_remaining = [item for i, item in enumerate(rest) if i != idx]
            sub_result = solve_no_rematch(next_remaining)
            if sub_result is not None:
                return [(first, opp), *sub_result]

        return None

    pairs = solve_no_rematch(ordered_pool)
    rematch_forced = False

    if pairs is None:
        rematch_forced = True
        remaining = list(ordered_pool)
        pairs = []
        while len(remaining) >= 2:
            first = remaining.pop(0)
            first_pts = get_points(first)
            first_played = played_opponents[first]

            best_idx = 0
            best_score = float("inf")
            for i, opp in enumerate(remaining):
                rematch_penalty = 10000 if opp in first_played else 0
                diff = abs(first_pts - get_points(opp))
                score = rematch_penalty + diff
                if score < best_score:
                    best_score = score
                    best_idx = i

            chosen = remaining.pop(best_idx)
            pairs.append((first, chosen))

    pairs.sort(
        key=lambda pair: (
            -(get_points(pair[0]) + get_points(pair[1])),
            -max(get_points(pair[0]), get_points(pair[1])),
        )
    )

    pairings = [
        {
            "table_number": idx + 1,
            "player1_id": p1,
            "player2_id": p2,
            "p1_wins": 0,
            "p2_wins": 0,
            "draws": 0,
            "is_bye": False,
            "status": "pending",
        }
        for idx, (p1, p2) in enumerate(pairs)
    ]

    if bye_player_id is not None:
        pairings.append(
            {
                "table_number": len(pairings) + 1,
                "player1_id": bye_player_id,
                "player2_id": None,
                "p1_wins": 2,
                "p2_wins": 0,
                "draws": 0,
                "is_bye": True,
                "status": "completed",
            }
        )

    return {"pairings": pairings, "rematchForced": rematch_forced}
