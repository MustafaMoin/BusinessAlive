"""Vercel entrypoint for the demo primary (separate project, root directory: services/primary-demo)."""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.main import app  # noqa: E402,F401
