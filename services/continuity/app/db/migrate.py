"""Run Alembic migrations programmatically: `python -m app.db.migrate`."""
import os
from typing import Optional

from alembic import command
from alembic.config import Config

HERE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def alembic_config(database_url: Optional[str] = None, schema: Optional[str] = None) -> Config:
    cfg = Config(os.path.join(HERE, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(HERE, "alembic"))
    if database_url:
        cfg.attributes["database_url"] = database_url
    if schema:
        cfg.attributes["schema"] = schema
    return cfg


def upgrade(database_url: Optional[str] = None, schema: Optional[str] = None) -> None:
    """Synchronous; call from a thread (asyncio.to_thread) when inside an event loop."""
    command.upgrade(alembic_config(database_url, schema), "head")


if __name__ == "__main__":
    upgrade()
    print("migrations applied")
