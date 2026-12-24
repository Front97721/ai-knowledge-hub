"""Skill 注册与按条计费统计，对应视频『一条 2000-5000 元』的商业模型。"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.audit.service import write_audit
from backend.db import models as m


def list_skills(db: Session, tenant_id: str, enabled_only: bool = False) -> list[m.Skill]:
    stmt = select(m.Skill).where(m.Skill.tenant_id == tenant_id)
    if enabled_only:
        stmt = stmt.where(m.Skill.enabled.is_(True))
    return list(db.execute(stmt.order_by(m.Skill.created_at if hasattr(m.Skill, "created_at") else m.Skill.id)).scalars())


def toggle_skill(db: Session, skill: m.Skill, enabled: bool, actor: str = "system") -> m.Skill:
    before = {"enabled": skill.enabled}
    skill.enabled = enabled
    write_audit(
        db,
        tenant_id=skill.tenant_id,
        actor=actor,
        action="Skill 启用" if enabled else "Skill 停用",
        target=skill.name,
        detail=f"{skill.type} · ¥{skill.price_per_call}/条",
        source="perm",
        before=before,
        after={"enabled": enabled},
    )
    db.commit()
    return skill


def record_call(db: Session, skill: m.Skill, count: int = 1, actor: str = "system") -> dict:
    """记录成功调用条数，返回本次收入估算。"""
    skill.call_count += count
    revenue = float(skill.price_per_call) * count
    write_audit(
        db,
        tenant_id=skill.tenant_id,
        actor=actor,
        action="Skill 调用",
        target=skill.name,
        detail=f"{count} 条 · ¥{revenue:,.0f}",
        source="tool",
        after={"call_count": skill.call_count, "revenue": revenue},
    )
    db.commit()
    return {"skill": skill.name, "calls": count, "revenue": revenue, "total_calls": skill.call_count}


def skills_summary(db: Session, tenant_id: str) -> dict:
    skills = list_skills(db, tenant_id)
    return {
        "total": len(skills),
        "enabled": sum(1 for s in skills if s.enabled),
        "total_calls": sum(s.call_count for s in skills),
        "estimated_revenue": sum(float(s.price_per_call) * s.call_count for s in skills),
    }
