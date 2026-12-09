from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import mimetypes
from pathlib import Path
import sys

import socketio
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .db import DatabaseManager, init_db
from .routers.live import create_live_router
from .routers.magic import create_magic_router
from .routers.players import create_players_router
from .routers.warhammer import create_warhammer_router
from .services.clients import ConnectedClientsRegistry
from .services.state import ClubState, build_live_snapshot

mimetypes.add_type("application/manifest+json", ".webmanifest")


def _extract_asgi_client_meta(environ: dict) -> tuple[str, str]:
    scope = environ.get("asgi.scope") or {}
    headers_map: dict[str, str] = {}
    for raw_k, raw_v in scope.get("headers") or []:
        try:
            k = raw_k.decode("latin-1").lower()
            v = raw_v.decode("latin-1")
            headers_map[k] = v
        except Exception:
            continue

    xff = environ.get("HTTP_X_FORWARDED_FOR") or headers_map.get("x-forwarded-for") or ""
    client_addr = ""
    client_tuple = scope.get("client")
    if isinstance(client_tuple, (tuple, list)) and client_tuple:
        client_addr = str(client_tuple[0] or "")
    if not client_addr:
        client_addr = str(environ.get("REMOTE_ADDR") or "")

    raw_ip = xff.split(",")[0].strip() if xff else client_addr
    user_agent = environ.get("HTTP_USER_AGENT") or headers_map.get("user-agent") or ""
    return raw_ip, str(user_agent)


def create_app(
    db_path: str | Path | None = None, port: int = 3001
) -> tuple[socketio.ASGIApp, FastAPI, socketio.AsyncServer, DatabaseManager, ClubState]:
    db = init_db(db_path)
    state = ClubState()
    clients_registry = ConnectedClientsRegistry()
    sio = socketio.AsyncServer(async_mode="asgi", cors_allowed_origins="*")

    async def emit_timers() -> None:
        await sio.emit("timer:state", state.warhammer_timer.get_public_state())
        await sio.emit("timers:state", state.get_timers_state())

    async def emit_projector() -> None:
        await sio.emit("projector:state", state.get_projector_state())

    async def emit_clients() -> None:
        await sio.emit("clients:state", clients_registry.list_clients())

    async def broadcast_live() -> None:
        await sio.emit("live:snapshot", build_live_snapshot(db, state))

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        stop_event = asyncio.Event()

        async def timer_watcher() -> None:
            while not stop_event.is_set():
                try:
                    wh_crossed = state.warhammer_timer.check_zero_crossing()
                    mtg_crossed = state.magic_timer.check_zero_crossing()
                    if wh_crossed or mtg_crossed:
                        await emit_timers()
                        await broadcast_live()
                except Exception:
                    pass
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=1.0)
                except asyncio.TimeoutError:
                    continue

        task = asyncio.create_task(timer_watcher())
        try:
            yield
        finally:
            stop_event.set()
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
            db.close()

    fastapi_app = FastAPI(title="CC-Events Python API", lifespan=lifespan)

    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @fastapi_app.exception_handler(HTTPException)
    async def custom_http_exception_handler(_request: Request, exc: HTTPException):
        return JSONResponse(
            status_code=exc.status_code, content={"error": str(exc.detail)}
        )

    @sio.event
    async def connect(sid, environ):
        raw_ip, user_agent = _extract_asgi_client_meta(environ or {})
        client = clients_registry.add(sid, raw_ip, user_agent)
        local_tag = " (locale)" if client["isLocal"] else ""
        print(
            f"[LAN] + Connesso: {client['ip']}{local_tag} ({client['device']}) — Totale: {len(clients_registry.list_clients())}",
            flush=True,
        )
        await sio.emit(
            "timer:state", state.warhammer_timer.get_public_state(), to=sid
        )
        await sio.emit("timers:state", state.get_timers_state(), to=sid)
        await sio.emit("projector:state", state.get_projector_state(), to=sid)
        await sio.emit("live:snapshot", build_live_snapshot(db, state), to=sid)
        await emit_clients()

    @sio.on("client:hello")
    async def on_client_hello(sid, payload=None):
        if not isinstance(payload, dict):
            return
        res = clients_registry.update_presence(sid, payload)
        if res is not None:
            client, changed = res
            if changed:
                pwa_tag = " [PWA]" if client["standalone"] else ""
                print(
                    f"[LAN] -> {client['ip']} ({client['device']}) su {client['role']} [{client['path']}]{pwa_tag}",
                    flush=True,
                )
                await emit_clients()

    @sio.event
    async def disconnect(sid):
        removed = clients_registry.remove(sid)
        if removed is not None:
            print(
                f"[LAN] - Disconnesso: {removed['ip']} ({removed['device']}) — Totale: {len(clients_registry.list_clients())}",
                flush=True,
            )
            await emit_clients()

    @sio.on("timer:start")
    async def on_timer_start(_sid, payload=None):
        ch = "magic" if (isinstance(payload, dict) and payload.get("channel") == "magic") else "warhammer"
        state.timers[ch].start()
        await emit_timers()
        await broadcast_live()

    @sio.on("timer:pause")
    async def on_timer_pause(_sid, payload=None):
        ch = "magic" if (isinstance(payload, dict) and payload.get("channel") == "magic") else "warhammer"
        state.timers[ch].pause()
        await emit_timers()
        await broadcast_live()

    @sio.on("timer:reset")
    async def on_timer_reset(_sid, payload=None):
        ch = "magic" if (isinstance(payload, dict) and payload.get("channel") == "magic") else "warhammer"
        state.timers[ch].reset()
        await emit_timers()
        await broadcast_live()

    @sio.on("timer:set")
    async def on_timer_set(_sid, payload=None):
        if not isinstance(payload, dict):
            return
        try:
            mins = float(payload.get("minutes"))
        except (TypeError, ValueError):
            return
        if 1 <= mins <= 600:
            ch = "magic" if payload.get("channel") == "magic" else "warhammer"
            state.timers[ch].set_duration_minutes(mins)
            await emit_timers()
            await broadcast_live()

    @sio.on("projector:set")
    async def on_projector_set(_sid, payload=None):
        if not isinstance(payload, dict):
            return
        if payload.get("screen") not in ("warhammer", "magic"):
            return
        state.set_projector_state(db, payload)
        await emit_projector()
        await broadcast_live()

    fastapi_app.include_router(create_players_router(db, broadcast_live))
    fastapi_app.include_router(create_warhammer_router(db, broadcast_live))
    fastapi_app.include_router(create_magic_router(db, state, broadcast_live))
    fastapi_app.include_router(
        create_live_router(
            db,
            state,
            port,
            emit_timers,
            emit_projector,
            broadcast_live,
            clients_registry.list_clients,
        )
    )

    # Serve built client static files when available (single-port production mode)
    if getattr(sys, "frozen", False):
        frozen_root = Path(
            getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent)
        )
        client_dist_dir = frozen_root / "client_dist"
    else:
        client_dist_dir = (
            Path(__file__).resolve().parent.parent.parent / "client" / "dist"
        )
    client_index = client_dist_dir / "index.html"
    if client_index.is_file():
        assets_dir = client_dist_dir / "assets"
        if assets_dir.is_dir():
            fastapi_app.mount(
                "/assets", StaticFiles(directory=str(assets_dir)), name="assets"
            )

        @fastapi_app.get("/{full_path:path}")
        async def spa_fallback(full_path: str):
            if full_path == "api" or full_path.startswith("api/") or full_path.startswith("socket.io"):
                raise HTTPException(404, "Endpoint non trovato.")
            candidate = (client_dist_dir / full_path).resolve()
            if (
                full_path
                and candidate.is_file()
                and client_dist_dir.resolve() in candidate.parents
            ):
                if candidate.suffix == ".webmanifest":
                    return FileResponse(
                        str(candidate), media_type="application/manifest+json"
                    )
                if full_path == "sw.js":
                    return FileResponse(
                        str(candidate),
                        media_type="application/javascript",
                        headers={"Cache-Control": "no-cache"},
                    )
                return FileResponse(str(candidate))
            return FileResponse(str(client_index))

    asgi_app = socketio.ASGIApp(
        sio, other_asgi_app=fastapi_app, socketio_path="socket.io"
    )
    return asgi_app, fastapi_app, sio, db, state


def create_asgi_app() -> socketio.ASGIApp:
    asgi_app, *_ = create_app()
    return asgi_app
