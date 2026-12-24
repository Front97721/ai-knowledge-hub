"""FastAPI 应用入口：一键启动即可演示全部核心链路。"""
from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from backend.api import approvals, auth, chat, kb, metrics, portal, skills, tools, workflows
from backend.config import BASE_DIR, settings
from backend.db.base import SessionLocal, init_db
from backend.db.seed import seed_if_empty


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    with SessionLocal() as db:
        seed_if_empty(db)
    import backend.mcp.tools  # noqa: F401  触发内置工具注册

    yield


app = FastAPI(
    title="企业 AI 知识中枢平台",
    description="知识库 + RAG 问答 + MCP 工具网关 + LangGraph 风格 Agent + 统一审计",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

for router in (auth.router, kb.router, chat.router, tools.router, workflows.router,
               approvals.router, skills.router, metrics.router, portal.router):
    app.include_router(router)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "database": "sqlite" if settings.is_sqlite else "postgresql",
        "embedding": settings.embedding_provider,
        "llm": settings.llm_provider,
    }


# Vite + React 组件化前端：托管构建产物；未构建时回退到归档原型
frontend_dist = BASE_DIR / "frontend" / "dist"
legacy_prototype = BASE_DIR / "docs" / "legacy-prototype"
static_dir = frontend_dist if frontend_dist.exists() else legacy_prototype
if static_dir.exists():
    app.mount("/", StaticFiles(directory=str(static_dir), html=True), name="frontend")
