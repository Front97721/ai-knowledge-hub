"""按 thread_id 持久化状态快照，支持人工审核后从断点继续。"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.agent.state import AgentState
from backend.db import models as m


def save(db: Session, state: AgentState) -> None:
    existing = db.execute(
        select(m.AgentRun).where(
            m.AgentRun.tenant_id == state["tenant_id"],
            m.AgentRun.thread_id == state["thread_id"],
        )
    ).scalar_one_or_none()
    if existing:
        existing.state = dict(state)
        existing.status = state.get("status", "running")
        existing.current_node = state.get("current_node", "")
    else:
        db.add(
            m.AgentRun(
                tenant_id=state["tenant_id"],
                thread_id=state["thread_id"],
                status=state.get("status", "running"),
                current_node=state.get("current_node", ""),
                state=dict(state),
            )
        )
    db.flush()


def load(db: Session, tenant_id: str, thread_id: str) -> AgentState | None:
    row = db.execute(
        select(m.AgentRun).where(
            m.AgentRun.tenant_id == tenant_id,
            m.AgentRun.thread_id == thread_id,
        )
    ).scalar_one_or_none()
    return AgentState(**row.state) if row else None
