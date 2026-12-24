"""测试环境：独立 SQLite 文件，避免污染演示数据。"""
from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.environ["DATABASE_URL"] = f"sqlite:///{ROOT / 'data' / 'test_hub.db'}"
os.environ.setdefault("JWT_SECRET", "test-secret")

from backend.db.base import Base, SessionLocal, engine  # noqa: E402
from backend.db import models  # noqa: E402,F401
from backend.db.seed import seed_if_empty  # noqa: E402


def pytest_sessionstart(session):
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        seed_if_empty(db)
