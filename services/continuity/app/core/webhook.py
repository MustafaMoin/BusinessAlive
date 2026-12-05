"""Webhook connection to the owner's own booking system (ADR-0005).

Safety rules for owner-supplied URLs (the API must never become a proxy into private networks):
- https only, no user:password in the URL, ports 443 or 8443 only;
- every resolved address must be public (no loopback, private, link-local, multicast, reserved or CGNAT);
- the check runs when the URL is saved and again before every request (DNS can change);
- redirects are never followed; responses larger than 64 KB are not read.

Requests are signed: header `BusinessAlive-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>`, and
`Idempotency-Key` is the request's stable ID, so a retried delivery can be recognised by the receiver.
"""
import asyncio
import base64
import hashlib
import hmac
import ipaddress
import json
import secrets
import socket
import time
from dataclasses import dataclass
from typing import Optional
from urllib.parse import urlsplit

import httpx
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.core.config import get_settings

ALLOWED_PORTS = {443, 8443}
MAX_RESPONSE = 64 * 1024
USER_AGENT = "BusinessAlive-Webhook/1.0 (+https://businessalive.tech/docs)"


class UnsafeUrl(ValueError):
    pass


# --- signing secret storage -----------------------------------------------------------------------
def _fernet() -> Fernet:
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=b"businessalive-webhook",
               info=b"secret-box-v1").derive(get_settings().secret_key.encode())
    return Fernet(base64.urlsafe_b64encode(key))


def new_secret() -> str:
    return "whsec_" + secrets.token_urlsafe(32)


def seal(secret: str) -> str:
    return _fernet().encrypt(secret.encode()).decode()


def unseal(token: str) -> Optional[str]:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except (InvalidToken, ValueError):
        return None


def sign(secret: str, body: bytes, ts: Optional[int] = None) -> str:
    ts = int(time.time()) if ts is None else ts
    mac = hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    return f"t={ts},v1={mac}"


# --- URL safety -------------------------------------------------------------------------------------
def _public(ip: str) -> bool:
    addr = ipaddress.ip_address(ip)
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped:
        addr = addr.ipv4_mapped
    return addr.is_global and not addr.is_multicast


def check_shape(url: str) -> str:
    """Validate the URL's form (no network). Returns the normalised URL."""
    url = (url or "").strip()
    if len(url) > 500:
        raise UnsafeUrl("The address is too long.")
    parts = urlsplit(url)
    if parts.scheme != "https":
        raise UnsafeUrl("Use an https:// address.")
    if not parts.hostname or parts.username or parts.password:
        raise UnsafeUrl("Use a plain https://host/path address without a username or password.")
    if (parts.port or 443) not in ALLOWED_PORTS:
        raise UnsafeUrl("Only ports 443 and 8443 are allowed.")
    host = parts.hostname.lower()
    if host in {"localhost"} or host.endswith((".local", ".internal", ".localhost")):
        raise UnsafeUrl("The address must be reachable on the public internet.")
    try:
        literal_ip_public = _public(host)
    except ValueError:
        literal_ip_public = None  # a hostname; resolved and checked in check_resolves
    if literal_ip_public is False:
        raise UnsafeUrl("The address must be reachable on the public internet.")
    return url


async def check_resolves(url: str) -> None:
    host = urlsplit(url).hostname
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise UnsafeUrl("That address could not be found (DNS).")
    ips = {i[4][0] for i in infos}
    if not ips or not all(_public(ip) for ip in ips):
        raise UnsafeUrl("The address must resolve to public internet addresses only.")


async def validate(url: str) -> str:
    url = check_shape(url)
    await check_resolves(url)
    return url


# --- calls ------------------------------------------------------------------------------------------
@dataclass
class Result:
    outcome: str  # ACK | TRANSIENT | PERMANENT  (probe: ACK means healthy)
    response_code: Optional[int]
    error_code: Optional[str]
    primary_id: Optional[str] = None
    latency_ms: Optional[int] = None


async def _send(method: str, url: str, *, body: Optional[bytes] = None, headers: Optional[dict] = None,
                timeout: float) -> tuple[Optional[int], bytes, Optional[str]]:
    try:
        await validate(url)
    except UnsafeUrl:
        return None, b"", "UNSAFE_URL"
    h = {"User-Agent": USER_AGENT, **(headers or {})}
    try:
        async with httpx.AsyncClient(follow_redirects=False, timeout=timeout) as client:
            async with client.stream(method, url, content=body, headers=h) as r:
                chunks, size = [], 0
                async for chunk in r.aiter_bytes():
                    size += len(chunk)
                    if size > MAX_RESPONSE:
                        break
                    chunks.append(chunk)
                return r.status_code, b"".join(chunks), None
    except httpx.TimeoutException:
        return None, b"", "TIMEOUT"
    except httpx.HTTPError:
        return None, b"", "CONNECT_ERROR"


async def probe(url: str, timeout: float = 5.0) -> Result:
    """Liveness: any HTTP answer below 500 means the receiver is up (many webhook URLs reject GET with 405)."""
    start = time.monotonic()
    code, _, err = await asyncio.wait_for(_send("GET", url, timeout=timeout), timeout + 1)
    latency = int((time.monotonic() - start) * 1000)
    if err:
        return Result("TRANSIENT", None, err, latency_ms=None)
    if code >= 500:
        return Result("TRANSIENT", code, f"HTTP_{code}", latency_ms=latency)
    return Result("ACK", code, "OK", latency_ms=latency)


async def deliver(url: str, secret: str, *, intent_id: str, kind: str, payload: dict, payload_hash: str,
                  received_at: str, timeout: float = 8.0) -> Result:
    body = json.dumps({"id": intent_id, "type": "request.received", "kind": kind, "received_at": received_at,
                       "payload_hash": payload_hash, "data": payload},
                      separators=(",", ":"), ensure_ascii=False).encode()
    headers = {"Content-Type": "application/json", "Idempotency-Key": intent_id,
               "BusinessAlive-Signature": sign(secret, body)}
    code, raw, err = await asyncio.wait_for(_send("POST", url, body=body, headers=headers, timeout=timeout), timeout + 1)
    if err == "UNSAFE_URL":
        return Result("PERMANENT", None, err)
    if err:
        return Result("TRANSIENT", None, err)
    if 200 <= code < 300:
        ref = None
        try:
            data = json.loads(raw or b"{}")
            ref = str(data.get("id") or data.get("booking_id") or "")[:120] if isinstance(data, dict) else None
        except (ValueError, UnicodeDecodeError):
            pass
        return Result("ACK", code, None, primary_id=ref or f"webhook:{intent_id[:8]}")
    if code == 429 or code >= 500 or code == 408:
        return Result("TRANSIENT", code, f"HTTP_{code}")
    return Result("PERMANENT", code, f"HTTP_{code}")
