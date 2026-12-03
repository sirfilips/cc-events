from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.main import create_app


def test_full_api_and_multiscreen_and_dualtimers(tmp_path):
    db_file = tmp_path / "test_club.db"
    _asgi_app, fastapi_app, _sio, db, _state = create_app(db_path=db_file, port=3001)

    with TestClient(fastapi_app) as client:
        # 1. Seed separated demo players (Warhammer and Magic)
        res = client.post("/api/players/seed-demo", json={"game": "warhammer"})
        assert res.status_code == 201
        players = res.json()
        assert len(players) == 8
        assert all(p["game"] == "warhammer" for p in players)

        res_mtg = client.post("/api/players/seed-demo", json={"game": "magic"})
        assert res_mtg.status_code == 201
        mtg_players = res_mtg.json()
        assert len(mtg_players) == 8
        assert all(p["game"] == "magic" for p in mtg_players)

        assert {p["id"] for p in players}.isdisjoint({p["id"] for p in mtg_players})
        assert len(client.get("/api/players?game=warhammer").json()) == 8
        assert len(client.get("/api/players?game=magic").json()) == 8

        # Error format check: {"error": "..."}
        dup = client.post("/api/players/seed-demo", json={"game": "warhammer"})
        assert dup.status_code == 400
        assert "error" in dup.json()

        # Cross-game guard: Magic player cannot enter Warhammer match
        cross_wh = client.post(
            "/api/wh/matches",
            json={
                "table_number": 9,
                "player1_id": players[0]["id"],
                "player1_faction": "Space Marines",
                "player2_id": mtg_players[0]["id"],
                "player2_faction": "Orks",
            },
        )
        assert cross_wh.status_code == 400
        assert "error" in cross_wh.json()

        # 2. Warhammer match lifecycle: create -> score -> undo -> complete -> leaderboard
        m_res = client.post(
            "/api/wh/matches",
            json={
                "table_number": 1,
                "player1_id": players[0]["id"],
                "player1_faction": "Space Marines",
                "player2_id": players[1]["id"],
                "player2_faction": "Orks",
            },
        )
        assert m_res.status_code == 201
        match = m_res.json()
        assert match["elo_preview"] is not None

        s1 = client.patch(
            f"/api/wh/matches/{match['id']}/score",
            json={
                "p1_primary": 45,
                "p1_secondary": 30,
                "p1_battle_ready": 10,
                "battle_round": 4,
            },
        ).json()
        assert s1["p1_total"] == 85
        assert s1["undo_count"] == 1

        s_undo = client.post(f"/api/wh/matches/{match['id']}/undo").json()
        assert s_undo["p1_total"] == 0
        assert s_undo["undo_count"] == 0

        client.patch(
            f"/api/wh/matches/{match['id']}/score",
            json={
                "p1_primary": 45,
                "p1_secondary": 35,
                "p1_battle_ready": 10,
                "p2_primary": 25,
                "p2_secondary": 20,
                "p2_battle_ready": 10,
                "battle_round": 5,
            },
        )
        done = client.post(f"/api/wh/matches/{match['id']}/complete").json()
        assert done["status"] == "completed"
        assert done["p1_elo_delta"] > 0 and done["p2_elo_delta"] < 0

        lb = client.get("/api/wh/leaderboard").json()
        assert len(lb) == 8
        assert lb[0]["id"] == players[0]["id"]
        assert all(p["game"] == "warhammer" for p in lb)

        # 3. Magic league + draft event + seating + round 1 + results + round 2
        lg = client.post(
            "/api/mtg/leagues",
            json={"name": "Lega Python", "season": "2026"},
        ).json()
        ev = client.post(
            "/api/mtg/events",
            json={
                "name": "Draft Python",
                "format": "draft",
                "league_id": lg["league"]["id"],
            },
        ).json()
        ev_id = ev["event"]["id"]

        # Cross-game guard: Warhammer player cannot enroll in Magic event
        cross_mtg = client.post(
            f"/api/mtg/events/{ev_id}/players",
            json={"player_id": players[0]["id"]},
        )
        assert cross_mtg.status_code == 400
        assert "error" in cross_mtg.json()

        for i in range(5):
            r = client.post(
                f"/api/mtg/events/{ev_id}/players",
                json={"player_id": mtg_players[i]["id"]},
            )
            assert r.status_code == 201

        seated = client.post(f"/api/mtg/events/{ev_id}/seating").json()
        assert len([p for p in seated["players"] if p["seat_number"] is not None]) == 5
        assert seated["event"]["total_rounds"] == 3

        r1 = client.post(f"/api/mtg/events/{ev_id}/next-round").json()
        assert r1["event"]["current_round"] == 1
        assert r1["event"]["total_rounds"] == 3
        assert len(r1["pairings"]) == 3

        for pr in r1["pairings"]:
            if not pr["is_bye"]:
                client.patch(
                    f"/api/mtg/pairings/{pr['id']}",
                    json={"p1_wins": 2, "p2_wins": 1, "draws": 0},
                )

        r2 = client.post(f"/api/mtg/events/{ev_id}/next-round").json()
        assert r2["event"]["current_round"] == 2

        r2_non_bye = [
            pr for pr in r2["pairings"] if pr["round_number"] == 2 and not pr["is_bye"]
        ]
        # Test 1-0 win and 0-0 draw recording
        res_1_0 = client.patch(
            f"/api/mtg/pairings/{r2_non_bye[0]['id']}",
            json={"p1_wins": 1, "p2_wins": 0, "draws": 0},
        )
        assert res_1_0.status_code == 200
        res_0_0 = client.patch(
            f"/api/mtg/pairings/{r2_non_bye[1]['id']}",
            json={"p1_wins": 0, "p2_wins": 0, "draws": 1},
        )
        assert res_0_0.status_code == 200

        r3 = client.post(f"/api/mtg/events/{ev_id}/next-round").json()
        assert r3["event"]["current_round"] == 3
        assert r3["event"]["total_rounds"] == 3

        for pr in [p for p in r3["pairings"] if p["round_number"] == 3 and not p["is_bye"]]:
            client.patch(
                f"/api/mtg/pairings/{pr['id']}",
                json={"p1_wins": 0, "p2_wins": 2, "draws": 0},
            )

        # Cannot exceed total_rounds (3)
        over_limit = client.post(f"/api/mtg/events/{ev_id}/next-round")
        assert over_limit.status_code == 400
        assert "error" in over_limit.json()

        # Verify league detail returns linked event with player_count and winner_name
        lg_detail = client.get(f"/api/mtg/leagues/{lg['league']['id']}").json()
        assert len(lg_detail["events"]) == 1
        assert lg_detail["events"][0]["player_count"] == 5
        assert isinstance(lg_detail["events"][0]["winner_name"], str)
        assert lg_detail["events"][0]["winner_name"] == lg_detail["standings"][0]["name"]

        # Verify 8 players -> 4 total_rounds
        ev8 = client.post(
            "/api/mtg/events",
            json={"name": "Constructed 8P", "format": "constructed"},
        ).json()
        ev8_id = ev8["event"]["id"]
        for i in range(8):
            r8 = client.post(
                f"/api/mtg/events/{ev8_id}/players",
                json={"player_id": mtg_players[i]["id"]},
            )
            assert r8.status_code == 201
        assert r8.json()["event"]["total_rounds"] == 4

        # 4. Dual independent timers (150m WH, 50m MTG)
        t_init = client.get("/api/timers").json()
        assert t_init["warhammer"]["durationSeconds"] == 150 * 60
        assert t_init["magic"]["durationSeconds"] == 50 * 60

        t_mtg = client.post("/api/timers/magic/start").json()
        assert t_mtg["magic"]["isRunning"] is True
        assert t_mtg["warhammer"]["isRunning"] is False

        t_set = client.post("/api/timers/magic/set", json={"minutes": 60}).json()
        assert t_set["magic"]["durationSeconds"] == 60 * 60
        assert t_set["warhammer"]["durationSeconds"] == 150 * 60

        # 5. Dual independent projector channels
        p1 = client.post(
            "/api/projector",
            json={"screen": "warhammer", "mode": "warhammer_elo"},
        ).json()
        assert p1["warhammer"]["mode"] == "warhammer_elo"
        assert p1["magic"]["mode"] == "magic_event"

        p2 = client.post(
            "/api/projector",
            json={
                "screen": "magic",
                "mode": "magic_league",
                "selectedLeagueId": lg["league"]["id"],
            },
        ).json()
        assert p2["warhammer"]["mode"] == "warhammer_elo"
        assert p2["magic"]["mode"] == "magic_league"

        # 6. Full live snapshot + SPA static check
        snap = client.get("/api/live-snapshot").json()
        assert len(snap["whLeaderboard"]) == 8
        assert snap["magicLeague"]["league"]["id"] == lg["league"]["id"]
        assert snap["screens"]["warhammer"]["mode"] == "warhammer_elo"

        for route in [
            "/live",
            "/live/warhammer",
            "/live/magic",
            "/live/split",
            "/play",
            "/play/table/1",
        ]:
            spa = client.get(route)
            assert spa.status_code == 200
            assert '<div id="root">' in spa.text

        logo_res = client.get("/logo.png")
        assert logo_res.status_code == 200

        manifest_res = client.get("/manifest.webmanifest")
        assert manifest_res.status_code == 200
        assert "application/manifest+json" in manifest_res.headers.get("content-type", "")
        manifest_data = manifest_res.json()
        assert manifest_data["display"] == "standalone"
        assert manifest_data["start_url"] == "/"

        sw_res = client.get("/sw.js")
        assert sw_res.status_code == 200
        assert "no-cache" in sw_res.headers.get("cache-control", "")
        assert "cc-events-shell" in sw_res.text

        for icon_path in [
            "/icons/icon-192.png",
            "/icons/icon-512.png",
            "/icons/icon-maskable-512.png",
            "/icons/apple-touch-icon.png",
        ]:
            icon_res = client.get(icon_path)
            assert icon_res.status_code == 200

        net_res = client.get("/api/network-info")
        assert net_res.status_code == 200
        net_data = net_res.json()
        assert "hostname" in net_data
        assert net_data["localHost"].endswith(".local")

        net_local = client.get(
            "/api/network-info", headers={"X-Forwarded-For": "127.0.0.1"}
        )
        assert net_local.status_code == 200
        assert net_local.json()["isHostPc"] is True

        net_remote = client.get(
            "/api/network-info", headers={"X-Forwarded-For": "192.0.2.55"}
        )
        assert net_remote.status_code == 200
        assert net_remote.json()["isHostPc"] is False

        clients_res = client.get("/api/connected-clients")
        assert clients_res.status_code == 200
        clients_data = clients_res.json()
        assert isinstance(clients_data["clients"], list)
        assert clients_data["count"] == len(clients_data["clients"])

    db.close()
