"""审计写入与查询。所有敏感操作必须经此模块，保证全平台可追溯。"""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.db import models as m


def write_audit(
    db: Session,
    *,
    tenant_id: str,
    actor: str,
    action: str,
    target: str = "",
    detail: str = "",
    source: str = "system",
    before: dict | None = None,
    after: dict | None = None,
) -> m.AuditLog:
    entry = m.AuditLog(
        tenant_id=tenant_id,
        actor=actor,
        action=action,
        target=target,
        detail=detail,
        source=source,
        before=before,
        after=after,
    )
    db.add(entry)
    db.flush()
    return entry


def list_audit(
    db: Session,
    tenant_id: str,
    *,
    source: str | None = None,
    keyword: str | None = None,
    limit: int = 100,
) -> list[m.AuditLog]:
    stmt = select(m.AuditLog).where(m.AuditLog.tenant_id == tenant_id)
    if source and source != "all":
        stmt = stmt.where(m.AuditLog.source == source)
    if keyword:
        like = f"%{keyword}%"
        stmt = stmt.where(
            m.AuditLog.action.like(like)
            | m.AuditLog.target.like(like)
            | m.AuditLog.detail.like(like)
        )
    stmt = stmt.order_by(m.AuditLog.created_at.desc()).limit(limit)
    return list(db.execute(stmt).scalars())


def audit_stats(db: Session, tenant_id: str) -> dict[str, int]:
    rows = db.execute(
        select(m.AuditLog.source, func.count(m.AuditLog.id))
        .where(m.AuditLog.tenant_id == tenant_id)
        .group_by(m.AuditLog.source)
    ).all()
    stats = {source: count for source, count in rows}
    stats["all"] = sum(stats.values())
    return stats
