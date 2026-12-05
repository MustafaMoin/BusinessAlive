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
