from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Iterable

FLOOR_PCT = 0.33


def _round_pct(ratio: float) -> float:
    return math.floor(ratio * 10000.0 + 0.5) / 100.0


@dataclass
class _PlayerAccumulator:
    player_id: int
    name: str
    nickname: str
    seat_number: int | None
    dropped: bool
    match_points: int = 0
    match_wins: int = 0
    match_losses: int = 0
    match_draws: int = 0
    byes: int = 0
    matches_completed: int = 0
    game_wins: int = 0
    game_losses: int = 0
    game_draws: int = 0
    opponents: list[int] = field(default_factory=list)

    def match_win_pct(self) -> float:
        if self.matches_completed == 0:
            return 0.0
        return self.match_points / (self.matches_completed * 3.0)

    def game_win_pct(self) -> float:
        total_games = self.game_wins + self.game_losses + self.game_draws
        if total_games == 0:
            return 0.0
        return (self.game_wins * 3.0 + self.game_draws) / (total_games * 3.0)


def _accumulate_pairings(
    acc_map: dict[int, _PlayerAccumulator], pairings: Iterable[dict]
) -> None:
    for p in pairings:
        if p.get("status") != "completed":
            continue

        p1 = acc_map.get(p["player1_id"])
        p2_id = p.get("player2_id")
        is_bye = bool(p.get("is_bye")) or p2_id is None

        if is_bye:
            if p1 is not None:
                p1.byes += 1
                p1.match_wins += 1
                p1.match_points += 3
                p1.matches_completed += 1
                p1_wins = int(p.get("p1_wins", 0))
                p1.game_wins += p1_wins if p1_wins > 0 else 2
                p1.game_losses += int(p.get("p2_wins", 0))
                p1.game_draws += int(p.get("draws", 0))
            continue

        p2 = acc_map.get(p2_id)
        if p1 is None or p2 is None:
            continue

        p1.matches_completed += 1
        p2.matches_completed += 1
        p1.opponents.append(p2.player_id)
        p2.opponents.append(p1.player_id)

        p1_wins = int(p.get("p1_wins", 0))
        p2_wins = int(p.get("p2_wins", 0))
        draws = int(p.get("draws", 0))

        p1.game_wins += p1_wins
        p1.game_losses += p2_wins
        p1.game_draws += draws

        p2.game_wins += p2_wins
        p2.game_losses += p1_wins
        p2.game_draws += draws

        if p1_wins > p2_wins:
            p1.match_wins += 1
            p1.match_points += 3
            p2.match_losses += 1
        elif p2_wins > p1_wins:
            p2.match_wins += 1
            p2.match_points += 3
            p1.match_losses += 1
        else:
            p1.match_draws += 1
            p2.match_draws += 1
            p1.match_points += 1
            p2.match_points += 1


def _finalize_standings(acc_map: dict[int, _PlayerAccumulator]) -> list[dict]:
    rows: list[dict] = []

    for acc in acc_map.values():
        gw_ratio = acc.game_win_pct()
        omw_ratio = 0.0
        ogw_ratio = 0.0

        if acc.opponents:
            omw_sum = 0.0
            ogw_sum = 0.0
            count = 0
            for opp_id in acc.opponents:
                opp = acc_map.get(opp_id)
                if opp is None:
                    continue
                omw_sum += max(FLOOR_PCT, opp.match_win_pct())
                ogw_sum += max(FLOOR_PCT, opp.game_win_pct())
                count += 1
            if count > 0:
                omw_ratio = omw_sum / count
                ogw_ratio = ogw_sum / count

        rows.append(
            {
                "rank": 0,
                "player_id": acc.player_id,
                "name": acc.name,
                "nickname": acc.nickname,
                "seat_number": acc.seat_number,
                "dropped": acc.dropped,
                "match_points": acc.match_points,
                "match_wins": acc.match_wins,
                "match_losses": acc.match_losses,
                "match_draws": acc.match_draws,
                "byes": acc.byes,
                "matches_completed": acc.matches_completed,
                "game_wins": acc.game_wins,
                "game_losses": acc.game_losses,
                "game_draws": acc.game_draws,
                "omw_pct": _round_pct(omw_ratio),
                "gw_pct": _round_pct(gw_ratio),
                "ogw_pct": _round_pct(ogw_ratio),
            }
        )

    rows.sort(
        key=lambda r: (
            -r["match_points"],
            -r["omw_pct"],
            -r["gw_pct"],
            -r["ogw_pct"],
            r["name"].lower(),
        )
    )

    for idx, row in enumerate(rows, start=1):
        row["rank"] = idx

    return rows


def compute_event_standings(players: list[dict], pairings: list[dict]) -> list[dict]:
    """
    Computes official MTG standings for a single event.
    Order: Match Points -> OMW% (33% floor, excl. Byes) -> GW% -> OGW% (33% floor).
    """
    acc_map: dict[int, _PlayerAccumulator] = {}
    for pl in players:
        pid = int(pl["player_id"])
        acc_map[pid] = _PlayerAccumulator(
            player_id=pid,
            name=str(pl["name"]),
            nickname=str(pl.get("nickname", "")),
            seat_number=pl.get("seat_number"),
            dropped=bool(pl.get("dropped", False)),
        )

    _accumulate_pairings(acc_map, pairings)
    return _finalize_standings(acc_map)


def compute_league_standings(events_data: list[dict]) -> list[dict]:
    """Computes cumulative League standings across multiple events."""
    acc_map: dict[int, _PlayerAccumulator] = {}
    events_played_map: dict[int, set[int]] = {}

    for ev in events_data:
        ev_id = int(ev["eventId"])
        for pl in ev["players"]:
            pid = int(pl["player_id"])
            if pid not in acc_map:
                acc_map[pid] = _PlayerAccumulator(
                    player_id=pid,
                    name=str(pl["name"]),
                    nickname=str(pl.get("nickname", "")),
                    seat_number=None,
                    dropped=False,
                )
            events_played_map.setdefault(pid, set()).add(ev_id)

        _accumulate_pairings(acc_map, ev["pairings"])

    base_rows = _finalize_standings(acc_map)
    for row in base_rows:
        row["events_played"] = len(events_played_map.get(row["player_id"], set()))
    return base_rows
