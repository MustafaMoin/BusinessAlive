"""In-process sliding-window rate limiter (per process; not shared across replicas).

Client address: uvicorn rewrites request.client from X-Forwarded-For only for proxies listed in
FORWARDED_ALLOW_IPS (default 127.0.0.1). Set it to the reverse proxy's address when deployed behind one,
otherwise every visitor shares the proxy's bucket.
"""
import time
from collections import defaultdict, deque

from fastapi import Request

from app.core.errors import ApiError

_hits: dict[tuple, deque] = defaultdict(deque)
_MAX_KEYS = 20_000


def client_ip(request: Request) -> str:
    from app.core.config import get_settings
    header = get_settings().client_ip_header
    if header:
        value = request.headers.get(header, "").split(",")[0].strip()
        if value:
            return value
    return request.client.host if request.client else "unknown"


def _prune(now: float, window: float) -> None:
    for k in [k for k, q in _hits.items() if not q or now - q[-1] > window]:
        del _hits[k]


def hit(key: tuple, limit: int, window: float, message: str) -> None:
    """Record one hit for `key`; raise 429 when more than `limit` hits fall inside `window` seconds."""
    now = time.monotonic()
    if len(_hits) > _MAX_KEYS:
        _prune(now, 3600)
    q = _hits[key]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise ApiError(429, "RATE_LIMITED", message, headers={"Retry-After": str(int(window))})
    q.append(now)


def reset() -> None:
    _hits.clear()
