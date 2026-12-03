"""Security primitives: password hashing, tokens, canonical payload hash, receipt tokens."""
import base64
import hashlib
import hmac
import json
import random
import secrets
import unicodedata
import uuid
from typing import Any

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

_ph = PasswordHasher()  # Argon2id with library defaults


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return _ph.verify(hashed_password, plain_password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


# Precomputed so unknown-user logins spend comparable time (reduces account enumeration by timing).
DUMMY_PASSWORD_HASH = _ph.hash("not-a-real-password")


def generate_token() -> str:
    return secrets.token_urlsafe(32)


def sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


# --- Canonical payload hash (protocol §1) -------------------------------------------------

class CanonicalizationError(ValueError):
    pass


def _normalize(value: Any) -> Any:
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, float):
        raise CanonicalizationError("floating point values are not allowed in payloads")
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        return unicodedata.normalize("NFC", value).strip()
    if isinstance(value, dict):
        return {unicodedata.normalize("NFC", str(k)): _normalize(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_normalize(v) for v in value]
    raise CanonicalizationError(f"unsupported type {type(value).__name__}")


def canonical_payload(payload: dict) -> dict:
    """Normalized payload that is stored and sent to the primary unchanged."""
    return _normalize(payload)


def compute_payload_hash(payload: dict, integration_id: uuid.UUID | str) -> str:
    canonical = {"integration_id": str(integration_id), "payload": _normalize(payload)}
    serialized = json.dumps(canonical, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


# --- Receipt tokens (protocol §1.2) -------------------------------------------------------

def generate_receipt_token(intent_id: uuid.UUID, hmac_secret: str, version: int) -> str:
    """Deterministic opaque token: v{n}.base64url(HMAC-SHA256(key, intent_id)). Never logged."""
    mac = hmac.new(hmac_secret.encode("utf-8"), str(intent_id).encode("utf-8"), hashlib.sha256).digest()
    return f"v{version}." + base64.urlsafe_b64encode(mac).rstrip(b"=").decode("ascii")


def hash_receipt_token(token: str) -> str:
    return sha256_hex(token)


# --- Retry backoff (protocol §2) ----------------------------------------------------------

def backoff_seconds(attempt_no: int, base: float = 2.0, cap: float = 60.0, jitter: float = 0.2,
                    rng: random.Random | None = None) -> float:
    """attempt_no is the attempt that just failed (1-based): 2, 4, 8, 16, 32, then 60, plus jitter."""
    if attempt_no < 1:
        attempt_no = 1
    delay = min(base * (2 ** (attempt_no - 1)), cap)
    r = (rng or random).random()
    return delay + delay * jitter * r
