from __future__ import annotations

import os
import re
import socket
import subprocess
from typing import Awaitable, Callable

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from ..db import DatabaseManager
from ..services.clients import normalize_client_ip
from ..services.state import ClubState, TimerChannel, build_live_snapshot

_ADAPTER_PREFIXES = (
    "Scheda LAN wireless ",
    "Scheda Ethernet ",
    "Scheda sconosciuta ",
    "Scheda PPP ",
    "Wireless LAN adapter ",
    "Ethernet adapter ",
    "Unknown adapter ",
    "Tunnel adapter ",
)
_IPV4_RE = re.compile(r"\b(\d{1,3}(?:\.\d{1,3}){3})\b")


def _clean_adapter_name(raw_header: str) -> str:
    name = raw_header.rstrip(":").strip()
    for prefix in _ADAPTER_PREFIXES:
        if name.startswith(prefix):
            return name[len(prefix) :].strip()
    return name


def get_lan_interfaces() -> list[dict[str, str]]:
    interfaces: list[dict[str, str]] = []
    seen_ips: set[str] = set()

    if os.name == "nt":
        try:
            proc = subprocess.run(
                ["ipconfig"],
                capture_output=True,
                text=True,
                errors="replace",
                timeout=3,
            )
            current_name = "Rete locale"
            for line in proc.stdout.splitlines():
                stripped = line.strip()
                if not stripped:
                    continue
                if not line[0].isspace() and stripped.endswith(":"):
                    current_name = _clean_adapter_name(stripped)
                    continue
                if "IPv4" in stripped:
                    match = _IPV4_RE.search(stripped)
                    if match:
                        ip = match.group(1)
                        if not ip.startswith("127.") and ip not in seen_ips:
                            seen_ips.add(ip)
                            interfaces.append({"name": current_name, "ip": ip})
        except Exception:
            pass

    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127.") and ip not in seen_ips:
                seen_ips.add(ip)
                interfaces.append({"name": "Rete locale", "ip": ip})
    except OSError:
        pass

    if not interfaces:
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
                sock.connect(("10.255.255.255", 1))
                ip = sock.getsockname()[0]
                if ip and not ip.startswith("127.") and ip not in seen_ips:
                    interfaces.append({"name": "Rete locale", "ip": ip})
        except OSError:
            pass

    return interfaces


def get_lan_addresses() -> list[str]:
    return [item["ip"] for item in get_lan_interfaces()]


def get_local_hostname() -> str:
    raw = socket.gethostname().strip().lower() or "localhost"
    return raw if raw.endswith(".local") else f"{raw}.local"


class TimerSetBody(BaseModel):
    minutes: float


class ProjectorSetBody(BaseModel):
    screen: str
    mode: str | None = None
    selectedEventId: int | None = None
    selectedLeagueId: int | None = None


def _parse_channel(raw: str) -> TimerChannel:
    if raw not in ("warhammer", "magic"):
        raise HTTPException(400, "Canale timer non valido.")
    return raw  # type: ignore[return-value]


def create_live_router(
    db: DatabaseManager,
    state: ClubState,
    port: int,
    emit_timers: Callable[[], Awaitable[None]],
    emit_projector: Callable[[], Awaitable[None]],
    broadcast_live: Callable[[], Awaitable[None]],
    get_connected_clients: Callable[[], list[dict]] | None = None,
) -> APIRouter:
    router = APIRouter(prefix="/api", tags=["live"])

    @router.get("/network-info")
    async def network_info(request: Request):
        interfaces = get_lan_interfaces()
        xff = request.headers.get("x-forwarded-for")
        remote = request.client.host if request.client else ""
        client_ip, is_local = normalize_client_ip(xff or remote)
        is_host_pc = is_local or any(item["ip"] == client_ip for item in interfaces)
        return {
            "ips": [item["ip"] for item in interfaces],
            "interfaces": interfaces,
            "hostname": socket.gethostname(),
            "localHost": get_local_hostname(),
            "isHostPc": is_host_pc,
            "serverPort": port,
            "devClientPort": 5173,
        }

    @router.get("/connected-clients")
    async def connected_clients():
        clients = get_connected_clients() if get_connected_clients else []
        return {
            "clients": clients,
            "count": len(clients),
        }

    @router.get("/live-snapshot")
    async def live_snapshot():
        return build_live_snapshot(db, state)

    # Dual timers
    @router.get("/timers")
    async def get_timers():
        return state.get_timers_state()

    @router.post("/timers/{channel}/start")
    async def start_channel_timer(channel: str):
        ch = _parse_channel(channel)
        state.timers[ch].start()
        await emit_timers()
        await broadcast_live()
        return state.get_timers_state()

    @router.post("/timers/{channel}/pause")
    async def pause_channel_timer(channel: str):
        ch = _parse_channel(channel)
        state.timers[ch].pause()
        await emit_timers()
        await broadcast_live()
        return state.get_timers_state()

    @router.post("/timers/{channel}/reset")
    async def reset_channel_timer(channel: str):
        ch = _parse_channel(channel)
        state.timers[ch].reset()
        await emit_timers()
        await broadcast_live()
        return state.get_timers_state()

    @router.post("/timers/{channel}/set")
    async def set_channel_timer(channel: str, body: TimerSetBody):
        ch = _parse_channel(channel)
        if body.minutes < 1 or body.minutes > 600:
            raise HTTPException(
                400, "Inserisci una durata valida tra 1 e 600 minuti."
            )
        state.timers[ch].set_duration_minutes(body.minutes)
        await emit_timers()
        await broadcast_live()
        return state.get_timers_state()

    # Legacy Warhammer timer aliases
    @router.get("/timer")
    async def get_legacy_timer():
        return state.warhammer_timer.get_public_state()

    @router.post("/timer/start")
    async def start_legacy_timer():
        res = state.warhammer_timer.start()
        await emit_timers()
        await broadcast_live()
        return res

    @router.post("/timer/pause")
    async def pause_legacy_timer():
        res = state.warhammer_timer.pause()
        await emit_timers()
        await broadcast_live()
        return res

    @router.post("/timer/reset")
    async def reset_legacy_timer():
        res = state.warhammer_timer.reset()
        await emit_timers()
        await broadcast_live()
        return res

    @router.post("/timer/set")
    async def set_legacy_timer(body: TimerSetBody):
        if body.minutes < 1 or body.minutes > 600:
            raise HTTPException(
                400, "Inserisci una durata valida tra 1 e 600 minuti."
            )
        res = state.warhammer_timer.set_duration_minutes(body.minutes)
        await emit_timers()
        await broadcast_live()
        return res

    # Dual independent projector screens
    @router.get("/projector")
    async def get_projector():
        return state.get_projector_state()

    @router.post("/projector")
    async def set_projector(body: ProjectorSetBody):
        if body.screen not in ("warhammer", "magic"):
            raise HTTPException(
                400, "Specifica uno schermo valido: warhammer o magic."
            )

        if body.screen == "warhammer":
            if body.mode not in ("warhammer_live", "warhammer_elo"):
                raise HTTPException(400, "Modalità schermo Warhammer non valida.")
            nxt = state.set_projector_state(
                db, {"screen": "warhammer", "mode": body.mode}
            )
            await emit_projector()
            await broadcast_live()
            return nxt

        if body.mode is not None and body.mode not in ("magic_event", "magic_league"):
            raise HTTPException(400, "Modalità schermo Magic non valida.")

        payload: dict = {"screen": "magic"}
        if body.mode is not None:
            payload["mode"] = body.mode
        fields_set = getattr(body, "model_fields_set", set())
        if "selectedEventId" in fields_set:
            payload["selectedEventId"] = body.selectedEventId
        if "selectedLeagueId" in fields_set:
            payload["selectedLeagueId"] = body.selectedLeagueId

        nxt = state.set_projector_state(db, payload)
        await emit_projector()
        await broadcast_live()
        return nxt

    return router
