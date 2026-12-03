from __future__ import annotations

from datetime import datetime, timezone
import re
import threading


def normalize_client_ip(raw: str | None) -> tuple[str, bool]:
    ip = (raw or "").split(",")[0].strip()
    if ip.startswith("::ffff:"):
        ip = ip[7:]
    if not ip or ip == "::1":
        ip = "127.0.0.1"
    is_local = ip in ("127.0.0.1", "localhost")
    return ip, is_local


def parse_device_label(user_agent: str | None) -> str:
    ua = user_agent or ""

    os_label = "Dispositivo"
    if re.search(r"iPad", ua, re.IGNORECASE):
        os_label = "iPad"
    elif re.search(r"iPhone", ua, re.IGNORECASE):
        os_label = "iPhone"
    elif re.search(r"Android", ua, re.IGNORECASE):
        os_label = (
            "Telefono Android"
            if re.search(r"Mobile", ua, re.IGNORECASE)
            else "Tablet Android"
        )
    elif re.search(r"Windows", ua, re.IGNORECASE):
        os_label = "Windows PC"
    elif re.search(r"Macintosh|Mac OS X", ua, re.IGNORECASE):
        os_label = "Mac"
    elif re.search(r"Linux", ua, re.IGNORECASE):
        os_label = "Linux"

    browser_label = "Browser"
    if re.search(r"Edg/", ua, re.IGNORECASE):
        browser_label = "Edge"
    elif re.search(r"OPR/", ua, re.IGNORECASE):
        browser_label = "Opera"
    elif re.search(r"Firefox/", ua, re.IGNORECASE):
        browser_label = "Firefox"
    elif re.search(r"CriOS/|Chrome/", ua, re.IGNORECASE):
        browser_label = "Chrome"
    elif re.search(r"Safari/", ua, re.IGNORECASE):
        browser_label = "Safari"

    return f"{os_label} • {browser_label}"


def resolve_client_role(path: str) -> str:
    clean = path.split("?")[0] or "/"
    m = re.match(r"^/play/table/(\d+)", clean)
    if m:
        return f"Giocatore WH (Tavolo {m.group(1)})"
    if clean == "/play" or clean.startswith("/play/"):
        return "Giocatori WH"
    if clean == "/live/warhammer":
        return "TV Warhammer"
    if clean == "/live/magic":
        return "TV Magic"
    if clean == "/live/split":
        return "TV Split"
    if clean == "/live" or clean.startswith("/live/"):
        return "Hub Proiettori"
    if clean == "/warhammer":
        return "TO Warhammer"
    if clean == "/magic":
        return "TO Magic"
    if clean == "/":
        return "Console Home"
    return "Connesso"


class ConnectedClientsRegistry:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._clients: dict[str, dict] = {}

    def add(
        self, sid: str, ip_raw: str | None, user_agent: str | None
    ) -> dict:
        ip, is_local = normalize_client_ip(ip_raw)
        info = {
            "id": sid,
            "ip": ip,
            "isLocal": is_local,
            "device": parse_device_label(user_agent),
            "path": "/",
            "role": "Connesso",
            "standalone": False,
            "connectedAt": datetime.now(timezone.utc).isoformat(),
        }
        with self._lock:
            self._clients[sid] = info
            return dict(info)

    def update_presence(
        self, sid: str, payload: dict
    ) -> tuple[dict, bool] | None:
        with self._lock:
            existing = self._clients.get(sid)
            if existing is None:
                return None

            raw_path = payload.get("path")
            next_path = (
                raw_path
                if isinstance(raw_path, str) and raw_path.startswith("/")
                else existing["path"]
            )
            raw_standalone = payload.get("standalone")
            next_standalone = (
                raw_standalone
                if isinstance(raw_standalone, bool)
                else existing["standalone"]
            )
            next_role = resolve_client_role(next_path)

            changed = (
                existing["path"] != next_path
                or existing["standalone"] != next_standalone
                or existing["role"] != next_role
            )

            existing["path"] = next_path
            existing["standalone"] = next_standalone
            existing["role"] = next_role
            return dict(existing), changed

    def remove(self, sid: str) -> dict | None:
        with self._lock:
            removed = self._clients.pop(sid, None)
            return dict(removed) if removed is not None else None

    def list_clients(self) -> list[dict]:
        with self._lock:
            items = [dict(c) for c in self._clients.values()]
        items.sort(key=lambda c: c["connectedAt"], reverse=True)
        items.sort(key=lambda c: 1 if c["isLocal"] else 0)
        return items
