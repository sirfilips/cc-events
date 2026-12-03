from __future__ import annotations

import os
import sys

import uvicorn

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

    uvicorn.run(
        "app.main:create_asgi_app",
        factory=True,
        host=HOST,
        port=PORT,
        reload=reload_mode,
        log_level="info",
    )


if __name__ == "__main__":
    main()
