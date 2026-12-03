"""Deployment entry point for platforms that look for a top-level ``main.py``
(for example Vercel's FastAPI runtime). Local development uses ``app.main:app``."""

from app.main import app

__all__ = ["app"]
