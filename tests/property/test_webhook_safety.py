"""ADR-0005: owner-supplied webhook URLs can never point the server at private networks, and requests are signed."""
import hashlib
import hmac

import pytest

from app.core import webhook


@pytest.mark.parametrize("url", [
    "http://example.com/hook",               # not https
    "https://user:pw@example.com/hook",      # credentials in URL
    "https://example.com:22/hook",           # odd port
    "https://localhost/hook",
    "https://printer.local/hook",
    "https://127.0.0.1/hook",
    "https://10.0.0.5/hook",
    "https://192.168.1.10/hook",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/hook",
    "https://100.64.0.1/hook",               # carrier-grade NAT
    "ftp://example.com/x",
    "",
])
def test_unsafe_urls_rejected(url):
    with pytest.raises(webhook.UnsafeUrl):
        webhook.check_shape(url)


@pytest.mark.parametrize("url", ["https://example.com/hook", "https://api.example.com:8443/booking?x=1"])
def test_public_https_shape_accepted(url):
    assert webhook.check_shape(url) == url


async def test_hostname_resolving_to_private_address_rejected(monkeypatch):
    async def fake_getaddrinfo(host, port, type=0):
        return [(2, 1, 6, "", ("10.1.2.3", 0))]
    import asyncio
    monkeypatch.setattr(asyncio.get_running_loop(), "getaddrinfo", fake_getaddrinfo)
    with pytest.raises(webhook.UnsafeUrl):
        await webhook.validate("https://sneaky.example.com/hook")


def test_signature_matches_documented_scheme():
    body = b'{"id":"x"}'
    header = webhook.sign("whsec_test", body, ts=1700000000)
    t, v1 = (p.split("=", 1)[1] for p in header.split(","))
    expected = hmac.new(b"whsec_test", b"1700000000." + body, hashlib.sha256).hexdigest()
    assert t == "1700000000" and v1 == expected


def test_secret_box_round_trip():
    s = webhook.new_secret()
    sealed = webhook.seal(s)
    assert s not in sealed and webhook.unseal(sealed) == s
    assert webhook.unseal("not-a-token") is None


def _docs_verify(raw_body: bytes, header: str, secret: str, now: float, tolerance=300) -> bool:
    """Copy of the receiver check published on /docs (apps/web/src/pages/Docs.tsx, VERIFY)."""
    parts = dict(p.split("=", 1) for p in header.split(","))
    t, sig = int(parts["t"]), parts["v1"]
    if abs(now - t) > tolerance:
        return False
    expected = hmac.new(secret.encode(), f"{t}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, sig)


from hypothesis import given, settings, strategies as st  # noqa: E402


@settings(max_examples=200, deadline=None)
@given(body=st.binary(max_size=2048), secret=st.text(min_size=8, max_size=64), flip=st.integers(min_value=0, max_value=2047))
def test_documented_verifier_accepts_real_signatures_and_rejects_changes(body, secret, flip):
    ts = 1_765_000_000
    header = webhook.sign(secret, body, ts)
    assert _docs_verify(body, header, secret, now=ts + 10)
    assert not _docs_verify(body, header, secret, now=ts + 301)      # replayed too late
    assert not _docs_verify(body, header, secret + "x", now=ts)       # wrong secret
    if body:
        i = flip % len(body)
        changed = body[:i] + bytes([body[i] ^ 1]) + body[i + 1:]
        assert not _docs_verify(changed, header, secret, now=ts)      # any changed byte fails
