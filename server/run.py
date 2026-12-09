from __future__ import annotations

import ctypes
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import threading
import time
import traceback
import webbrowser

import uvicorn

SERVER_DIR = str(Path(__file__).resolve().parent)
if SERVER_DIR not in sys.path:
    sys.path.insert(0, SERVER_DIR)

from app.db import resolve_db_path
from app.main import create_asgi_app
from app.routers.live import get_lan_interfaces, get_local_hostname

PORT = int(os.environ.get("PORT", "3001"))
HOST = "0.0.0.0"


def _is_port_in_use(port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.5):
            return True
    except OSError:
        return False


def _find_app_browser() -> str | None:
    if os.name != "nt":
        return None

    pf_x86 = os.environ.get("ProgramFiles(x86)", "")
    pf = os.environ.get("ProgramFiles", "")
    local_app = os.environ.get("LOCALAPPDATA", "")

    candidates = [
        shutil.which("msedge"),
        os.path.join(pf_x86, "Microsoft", "Edge", "Application", "msedge.exe") if pf_x86 else "",
        os.path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe") if pf else "",
        os.path.join(local_app, "Microsoft", "Edge", "Application", "msedge.exe") if local_app else "",
        shutil.which("chrome"),
        os.path.join(pf, "Google", "Chrome", "Application", "chrome.exe") if pf else "",
        os.path.join(pf_x86, "Google", "Chrome", "Application", "chrome.exe") if pf_x86 else "",
        os.path.join(local_app, "Google", "Chrome", "Application", "chrome.exe") if local_app else "",
    ]
    for path in candidates:
        if path and os.path.isfile(path):
            return path
    return None


def _open_app_window(url: str) -> None:
    browser = _find_app_browser()
    if browser:
        try:
            subprocess.Popen(
                [browser, f"--app={url}", "--window-size=1280,820"],
                close_fds=True,
            )
            return
        except Exception:
            pass
    try:
        webbrowser.open(url)
    except Exception:
        pass


def _open_browser_when_ready(port: int) -> None:
    url = f"http://localhost:{port}"
    deadline = time.monotonic() + 10.0
    while time.monotonic() < deadline:
        if _is_port_in_use(port):
            _open_app_window(url)
            return
        time.sleep(0.25)


def _set_console_title(title: str) -> None:
    if os.name != "nt":
        return
    try:
        ctypes.windll.kernel32.SetConsoleTitleW(title)
    except Exception:
        pass


def main() -> None:
    is_frozen = getattr(sys, "frozen", False)
    reload_mode = ("--reload" in sys.argv) and not is_frozen
    open_browser = is_frozen and ("--no-browser" not in sys.argv)

    if is_frozen:
        _set_console_title(f"CC-Events Server (Porta {PORT})")

    if is_frozen and _is_port_in_use(PORT):
        print(
            f"\n[CC-Events] Il server è già in esecuzione sulla porta {PORT}.",
            flush=True,
        )
        if open_browser:
            print(
                f"[CC-Events] Apro la finestra app su http://localhost:{PORT}...",
                flush=True,
            )
            _open_app_window(f"http://localhost:{PORT}")
        time.sleep(2.0)
        return

    interfaces = get_lan_interfaces()
    local_host = get_local_hostname()
    db_file = resolve_db_path()

    print("\n==================================================")
    print(f"  CC-Events Server su http://{HOST}:{PORT}")
    print("==================================================")
    print(f"  Database:      {db_file}")
    print(f"  Locale:        http://localhost:{PORT}")
    if is_frozen:
        print(f"  mDNS (.local): http://{local_host}:{PORT}")
        for iface in interfaces:
            print(f"  [{iface['name']}] http://{iface['ip']}:{PORT}")
        print("--------------------------------------------------")
        print("  Chiudi questa finestra (o CTRL+C) per spegnere.")
    else:
        print(
            f"  mDNS (.local): Prod: http://{local_host}:{PORT} | Dev: http://{local_host}:5173"
        )
        for iface in interfaces:
            print(
                f"  [{iface['name']}] Prod: http://{iface['ip']}:{PORT} | Dev: http://{iface['ip']}:5173"
            )
    print("==================================================\n", flush=True)

    if open_browser:
        threading.Thread(
            target=_open_browser_when_ready, args=(PORT,), daemon=True
        ).start()

    if is_frozen:
        uvicorn.run(
            create_asgi_app(),
            host=HOST,
            port=PORT,
            log_level="info",
        )
        return

    uvicorn_kwargs: dict = {
        "factory": True,
        "host": HOST,
        "port": PORT,
        "app_dir": SERVER_DIR,
        "reload": reload_mode,
        "log_level": "info",
    }
    if reload_mode:
        uvicorn_kwargs["reload_dirs"] = [SERVER_DIR]

    uvicorn.run("app.main:create_asgi_app", **uvicorn_kwargs)


if __name__ == "__main__":
    if getattr(sys, "frozen", False):
        try:
            main()
        except KeyboardInterrupt:
            pass
        except Exception:
            traceback.print_exc()
            try:
                input("\nErrore durante l'avvio. Premi INVIO per chiudere...")
            except EOFError:
                pass
            sys.exit(1)
    else:
        main()
