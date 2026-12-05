"""Application configuration loaded from environment / .env (never hardcode secrets)."""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", case_sensitive=False, extra="ignore")

    # Continuity database. Required; no credential defaults are shipped.
    database_url: str = ""
    # Dedicated Postgres schema so the app never collides with other tables in a shared instance.
    db_schema: str = "ba"

    # Primary adapter (fixed, server-side configured; never taken from user input).
    primary_adapter_url: str = "http://127.0.0.1:8081"
    primary_adapter_secret: str = ""

    # Receipt HMAC keys. Old versions stay listed while receipts are valid.
    receipt_hmac_secret: str = ""
    receipt_key_version: int = 1
    receipt_ttl_days: int = 30

    # Sessions. secret_key derives CSRF tokens (HMAC of the session token hash).
    secret_key: str = ""
    session_max_age_seconds: int = 8 * 60 * 60
    cookie_secure: bool = False  # set true behind HTTPS
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Public intake rate limit (per client IP + slug, in-process; P0 only)
    intake_rate_per_minute: int = 30
    # Header holding the client address set by the hosting proxy (e.g. x-real-ip on Vercel). Empty = socket peer.
    # Only set this when the platform overwrites the header, otherwise clients could spoof it.
    client_ip_header: str = ""
    # Sign-in attempts per minute per (IP, email); per IP allows three times this.
    login_rate_per_minute: int = 30
    # Largest accepted request body (bytes). Every API body is small JSON.
    max_body_bytes: int = 65536
    # Synthetic requests a sandbox may hold in total (burst + public form).
    sandbox_max_intents: int = 500
    # Self-serve sign-up (ADR-0005).
    signup_enabled: bool = True
    signup_per_ip_per_hour: int = 5

    demo_mode: bool = False

    # Proof reports are signed with Ed25519. If unset, the key is derived from SECRET_KEY (HKDF), so it is
    # stable across restarts and replicas that share SECRET_KEY. Rotating either rotates the key id.
    proof_signing_key: str = ""

    # Judge sandbox: isolated synthetic workspaces created on demand.
    sandbox_enabled: bool = True
    sandbox_ttl_hours: int = 24
    sandbox_max_active: int = 200
    sandbox_per_ip_per_hour: int = 5

    # Email alerts (Resend). Nothing is sent unless both are set; sandbox workspaces never send.
    resend_api_key: str = ""
    alert_from_email: str = ""
    public_app_url: str = "http://localhost:3000"

    def require(self) -> None:
        missing = [n for n in ("database_url", "secret_key", "receipt_hmac_secret", "primary_adapter_secret")
                   if not getattr(self, n)]
        if missing:
            raise RuntimeError(f"Missing required settings: {', '.join(missing).upper()}")
        if self.public_app_url.startswith("https://") and not self.cookie_secure:
            raise RuntimeError("PUBLIC_APP_URL is https, so COOKIE_SECURE must be true "
                               "(otherwise the session cookie can travel over plain HTTP)")


def normalize_db_url(url: str) -> str:
    if url.startswith("postgresql://"):
        return "postgresql+asyncpg://" + url[len("postgresql://"):]
    if url.startswith("postgres://"):
        return "postgresql+asyncpg://" + url[len("postgres://"):]
    return url


@lru_cache()
def get_settings() -> Settings:
    return Settings()
