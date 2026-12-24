"""Skills 市场 API。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.auth.deps import CurrentUser, get_current_user, require_role
from backend.db.base import get_db
from backend.db import models as m
from backend.schemas import SkillOut
from backend.skills.registry import list_skills, record_call, skills_summary, toggle_skill

router = APIRouter(prefix="/api/skills", tags=["Skills"])


@router.post("", status_code=201)
def create_skill(
    payload: dict,
    user: CurrentUser = Depends(require_role("editor")),
    db: Session = Depends(get_db),
):
    name = (payload.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Skill 名称不能为空")
    if db.query(m.Skill).filter(m.Skill.tenant_id == user.tenant_id, m.Skill.name == name).first():
        raise HTTPException(status_code=400, detail="同名 Skill 已存在")
    skill = m.Skill(
        tenant_id=user.tenant_id,
        name=name,
        type=payload.get("type") or "hitl",
        description=payload.get("description") or "",
        price_per_call=float(payload.get("price_per_call") or 2000),
        trigger_config=payload.get("trigger_config") or {"mode": "manual"},
        steps=payload.get("steps") or ["字段抽取", "人工审核", "写入业务系统"],
        enabled=True,
    )
    db.add(skill)
    db.flush()
    from backend.audit.service import write_audit
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="创建 Skill",
        target=name, detail=f"{'人机协同型' if skill.type == 'hitl' else '定时型'} · ¥{skill.price_per_call}/条",
        source="tool", after={"name": name, "type": skill.type, "price": float(skill.price_per_call)},
    )
    db.commit()
    return {"id": skill.id, "name": skill.name, "type": skill.type,
            "description": skill.description, "price_per_call": float(skill.price_per_call),
            "enabled": skill.enabled, "call_count": 0}


@router.get("", response_model=list[SkillOut])
def list_all(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return [
        SkillOut(
            id=s.id,
            name=s.name,
            type=s.type,
            description=s.description,
            price_per_call=float(s.price_per_call),
            enabled=s.enabled,
            call_count=s.call_count,
        )
        for s in list_skills(db, user.tenant_id)
    ]


@router.get("/summary")
def summary(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return skills_summary(db, user.tenant_id)


@router.post("/{skill_id}/toggle")
def toggle(
    skill_id: str,
    enabled: bool,
    user: CurrentUser = Depends(require_role("editor")),
    db: Session = Depends(get_db),
):
    skill = db.get(m.Skill, skill_id)
    if not skill or skill.tenant_id != user.tenant_id:
        raise HTTPException(status_code=404, detail="Skill 不存在")
    skill = toggle_skill(db, skill, enabled, actor=user.name)
    return {"id": skill.id, "enabled": skill.enabled}


@router.post("/{skill_id}/call")
def call(
    skill_id: str,
    count: int = 1,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    skill = db.get(m.Skill, skill_id)
    if not skill or skill.tenant_id != user.tenant_id:
        raise HTTPException(status_code=404, detail="Skill 不存在")
    if not skill.enabled:
        raise HTTPException(status_code=400, detail="Skill 已停用")
    return record_call(db, skill, count, actor=user.name)
