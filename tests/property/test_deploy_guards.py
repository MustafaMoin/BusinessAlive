"""Deployment guards: an https deployment must use Secure cookies and must not seed the published demo password."""
import pytest

from app.core.config import Settings
from app import seed


def _settings(**over) -> Settings:
    base = dict(database_url="postgresql+asyncpg://u:p@h/d", secret_key="s" * 32, receipt_hmac_secret="r" * 32,
                primary_adapter_secret="a" * 32)
    base.update(over)
    return Settings(**base)


def test_https_requires_secure_cookie():
    with pytest.raises(RuntimeError, match="COOKIE_SECURE"):
        _settings(public_app_url="https://businessalive.tech", cookie_secure=False).require()
    _settings(public_app_url="https://businessalive.tech", cookie_secure=True).require()
    _settings(public_app_url="http://localhost:3000", cookie_secure=False).require()  # local dev unchanged


def test_public_seed_refuses_default_password(monkeypatch):
    monkeypatch.delenv("DEMO_PASSWORD", raising=False)
    assert seed.demo_password("http://localhost:3000") == "demo123"
    with pytest.raises(SystemExit):
        seed.demo_password("https://businessalive.tech")
    monkeypatch.setenv("DEMO_PASSWORD", "short")
    with pytest.raises(SystemExit):
        seed.demo_password("https://businessalive.tech")
    monkeypatch.setenv("DEMO_PASSWORD", "a-unique-judge-password")
    assert seed.demo_password("https://businessalive.tech") == "a-unique-judge-password"
