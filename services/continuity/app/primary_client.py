"""Client for the fixed, server-configured primary adapter. URL is never user supplied (no arbitrary probing)."""
import time
from dataclasses import dataclass
from typing import Optional

import httpx

from app.core.config import get_settings


@dataclass
class ProbeResult:
    healthy: bool
    latency_ms: Optional[int]
    result_code: str


@dataclass
class DeliveryResult:
    outcome: str  # ACK | TRANSIENT | PERMANENT
    response_code: Optional[int]
    error_code: Optional[str]
    primary_id: Optional[str] = None
    retry_after: Optional[float] = None


_client: Optional[httpx.AsyncClient] = None
_client_loop = None


def _http() -> httpx.AsyncClient:
    """One keep-alive connection pool per event loop (avoids a TCP handshake per call)."""
    import asyncio
    global _client, _client_loop
    loop = asyncio.get_running_loop()
    if _client is None or _client_loop is not loop or _client.is_closed:
        _client = httpx.AsyncClient(limits=httpx.Limits(max_connections=32, max_keepalive_connections=16))
        _client_loop = loop
    return _client


def _headers() -> dict:
    return {"Authorization": f"Bearer {get_settings().primary_adapter_secret}"}


def _base() -> str:
    return get_settings().primary_adapter_url.rstrip("/")


async def probe(tenant_key: Optional[str] = None, timeout: float = 3.0) -> ProbeResult:
    start = time.monotonic()
    try:
        params = {"tenant_key": tenant_key} if tenant_key else None
        r = await _http().get(f"{_base()}/internal/v1/health", params=params, timeout=timeout)
        latency = int((time.monotonic() - start) * 1000)
        if r.status_code != 200:
            return ProbeResult(False, latency, f"HTTP_{r.status_code}")
        try:
            ok = r.json().get("status") == "ok"
        except ValueError:
            ok = False
        return ProbeResult(ok, latency, "OK" if ok else "BAD_SHAPE")
    except httpx.TimeoutException:
        return ProbeResult(False, None, "TIMEOUT")
    except httpx.HTTPError:
        return ProbeResult(False, None, "CONNECT_ERROR")


async def deliver(*, tenant_key: str, integration_id: str, external_intent_id: str, payload_hash: str,
                  payload: dict, timeout: float = 8.0) -> DeliveryResult:
    body = {"tenant_key": tenant_key, "integration_id": integration_id,
            "external_intent_id": external_intent_id, "payload_hash": payload_hash, "payload": payload}
    import asyncio
    try:
        # httpx timeouts apply per phase (pool, connect, write, read); wait_for bounds the whole call so a
        # delivery can never outlive its lease.
        r = await asyncio.wait_for(
            _http().post(f"{_base()}/internal/v1/intents", json=body, headers=_headers(), timeout=timeout), timeout)
    except (httpx.TimeoutException, asyncio.TimeoutError):
        return DeliveryResult("TRANSIENT", None, "TIMEOUT")
    except httpx.HTTPError:
        return DeliveryResult("TRANSIENT", None, "CONNECT_ERROR")

    code = r.status_code
    if 200 <= code < 300:
        try:
            ack = r.json()
        except ValueError:
            return DeliveryResult("TRANSIENT", code, "MALFORMED_ACK")
        # Only accept an ack that matches this exact intent and payload hash.
        if (isinstance(ack, dict) and ack.get("external_intent_id") == external_intent_id
                and ack.get("payload_hash") == payload_hash and ack.get("primary_id")):
            return DeliveryResult("ACK", code, None, primary_id=str(ack["primary_id"]))
        return DeliveryResult("TRANSIENT", code, "MALFORMED_ACK")
    if code == 409:
        return DeliveryResult("PERMANENT", code, "PRIMARY_CONFLICT")
    if code == 429 or code >= 500:
        retry_after = None
        if "Retry-After" in r.headers:
            try:
                retry_after = min(float(r.headers["Retry-After"]), 60.0)
            except ValueError:
                pass
        return DeliveryResult("TRANSIENT", code, f"HTTP_{code}", retry_after=retry_after)
    return DeliveryResult("PERMANENT", code, f"HTTP_{code}")


async def demo_state(tenant_key: str) -> dict:
    r = await _http().get(f"{_base()}/internal/v1/demo/{tenant_key}", headers=_headers(), timeout=3.0)
    r.raise_for_status()
    return r.json()


async def demo_verify(tenant_key: str, items: list[dict]) -> dict:
    """Adapter capability used by the Proof Engine (demo adapter only)."""
    r = await _http().post(f"{_base()}/internal/v1/demo/{tenant_key}/verify", json={"items": items},
                           headers=_headers(), timeout=10.0)
    r.raise_for_status()
    return r.json()


async def demo_fault(tenant_key: str, mode: str) -> dict:
    r = await _http().post(f"{_base()}/internal/v1/demo/{tenant_key}/fault", json={"mode": mode},
                           headers=_headers(), timeout=3.0)
    r.raise_for_status()
    return r.json()
