"""Independent copy of the canonical payload hash (protocol §1). Must match continuity's
app.core.auth.compute_payload_hash; tests/property/test_hash_parity.py checks they agree."""
import hashlib
import json
import unicodedata
from typing import Any


def _normalize(value: Any) -> Any:
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, float):
        raise ValueError("floats not allowed")
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        return unicodedata.normalize("NFC", value).strip()
    if isinstance(value, dict):
        return {unicodedata.normalize("NFC", str(k)): _normalize(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_normalize(v) for v in value]
    raise ValueError(f"unsupported type {type(value).__name__}")


def payload_hash(payload: dict, integration_id: str) -> str:
    canonical = {"integration_id": str(integration_id), "payload": _normalize(payload)}
    return hashlib.sha256(json.dumps(canonical, sort_keys=True, separators=(",", ":"),
                                     ensure_ascii=False).encode("utf-8")).hexdigest()
