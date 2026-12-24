"""数据看板与统一审计 API。"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.audit.service import audit_stats, list_audit
from backend.auth.deps import CurrentUser, get_current_user
from backend.db.base import get_db
from backend.db import models as m
from backend.schemas import AuditOut, MetricsOut
from backend.skills.registry import skills_summary

router = APIRouter(prefix="/api", tags=["看板与审计"])


@router.get("/metrics/overview", response_model=MetricsOut)
def overview(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    def count(model, **filters):
        stmt = select(func.count()).select_from(model).where(model.tenant_id == user.tenant_id)
        for key, value in filters.items():
            stmt = stmt.where(getattr(model, key) == value)
        return db.execute(stmt).scalar() or 0

    return MetricsOut(
        chats=count(m.MetricEvent, kind="chat"),
        tool_calls=count(m.ToolCallLog),
        approvals_pending=count(m.Approval, status="pending"),
        documents=count(m.Document),
        audit_by_source=audit_stats(db, user.tenant_id),
        skills=skills_summary(db, user.tenant_id),
    )


@router.get("/audit", response_model=list[AuditOut])
def audit(
    source: str | None = None,
    keyword: str | None = None,
    limit: int = 100,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return [
        AuditOut(
            id=a.id,
            actor=a.actor,
            action=a.action,
            target=a.target,
            detail=a.detail,
            source=a.source,
            created_at=a.created_at,
        )
        for a in list_audit(db, user.tenant_id, source=source, keyword=keyword, limit=limit)
    ]


@router.get("/audit/stats")
def audit_statistics(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return audit_stats(db, user.tenant_id)
