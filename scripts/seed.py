"""Demo setup: apply continuity migrations, then seed synthetic data.

Run from the repo root: python scripts/seed.py
Reads DATABASE_URL etc. from services/continuity/.env.
"""
import asyncio
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTINUITY = os.path.join(ROOT, "services", "continuity")
os.chdir(CONTINUITY)  # so pydantic-settings finds services/continuity/.env
sys.path.insert(0, CONTINUITY)

from app.db.migrate import upgrade  # noqa: E402
from app.seed import main  # noqa: E402

if __name__ == "__main__":
    upgrade()
    asyncio.run(main())
