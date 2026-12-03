from __future__ import annotations

import os
from pathlib import Path
import sys

import uvicorn

SERVER_DIR = str(Path(__file__).resolve().parent)
if SERVER_DIR not in sys.path:
    sys.path.insert(0, SERVER_DIR)

from app.routers.live import get_lan_interfaces, get_local_hostname

PORT = int(os.environ.get("PORT", "3001"))
HOST = "0.0.0.0"


def main() -> None:
    reload_mode = "--reload" in sys.argv
    interfaces = get_lan_interfaces()
    local_host = get_local_hostname()
    print("\n==================================================")
    print(f"  CC-Events Python Server su http://{HOST}:{PORT}")
    print("==================================================")
    print(f"  Locale:        http://localhost:{PORT}")
    print(
        f"  mDNS (.local): Prod: http://{local_host}:{PORT} | Dev: http://{local_host}:5173"
    )
    for iface in interfaces:
        print(
            f"  [{iface['name']}] Prod: http://{iface['ip']}:{PORT} | Dev: http://{iface['ip']}:5173"
        )
    print("==================================================\n")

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
    main()
