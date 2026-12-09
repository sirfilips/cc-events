# -*- mode: python ; coding: utf-8 -*-
from pathlib import Path

from PyInstaller.utils.hooks import collect_submodules

ROOT = Path(SPECPATH).resolve().parent
SERVER_DIR = ROOT / "server"
CLIENT_DIST = ROOT / "client" / "dist"
ICON_PATH = ROOT / "packaging" / "logo.ico"

hiddenimports = [
    "app",
    "app.db",
    "app.main",
    "app.routers",
    "app.routers.live",
    "app.routers.magic",
    "app.routers.players",
    "app.routers.warhammer",
    "app.services",
    "app.services.clients",
    "app.services.elo",
    "app.services.mtg_standings",
    "app.services.mtg_swiss",
    "app.services.state",
    "uvicorn.logging",
    "uvicorn.loops",
    "uvicorn.loops.auto",
    "uvicorn.loops.asyncio",
    "uvicorn.protocols",
    "uvicorn.protocols.http",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.http.h11_impl",
    "uvicorn.protocols.http.httptools_impl",
    "uvicorn.protocols.websockets",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.protocols.websockets.websockets_impl",
    "uvicorn.protocols.websockets.wsproto_impl",
    "uvicorn.lifespan",
    "uvicorn.lifespan.on",
    "uvicorn.lifespan.off",
    "engineio.async_drivers.asgi",
    "socketio",
    "fastapi",
    "starlette",
    "pydantic",
]
hiddenimports += collect_submodules("uvicorn")
hiddenimports += collect_submodules("engineio")
hiddenimports += collect_submodules("socketio")

a = Analysis(
    [str(SERVER_DIR / "run.py")],
    pathex=[str(SERVER_DIR)],
    binaries=[],
    datas=[(str(CLIENT_DIST), "client_dist")],
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="CC-Events",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=str(ICON_PATH),
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name="CC-Events",
)
