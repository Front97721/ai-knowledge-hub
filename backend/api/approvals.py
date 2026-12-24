"""审核中心 API。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.agent.graph import agent_graph
from backend.auth.deps import CurrentUser, get_current_user, require_role
from backend.db.base import get_db
from backend.db import models as m
from backend.schemas import ApprovalDecision

router = APIRouter(prefix="/api/approvals", tags=["审核中心"])


@router.get("")
def list_approvals(
    status: str = "pending",
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(m.Approval)
        .filter(m.Approval.tenant_id == user.tenant_id, m.Approval.status == status)
        .order_by(m.Approval.created_at.desc())
        .all()
    )
    return [
        {
            "id": a.id,
            "thread_id": a.thread_id,
            "title": a.title,
            "draft": a.draft,
            "risk_note": a.risk_note,
            "tool_name": a.tool_name,
            "status": a.status,
            "created_at": a.created_at.isoformat() if a.created_at else None,
        }
        for a in rows
    ]


@router.post("/{approval_id}/decide")
def decide(
    approval_id: str,
    payload: ApprovalDecision,
    user: CurrentUser = Depends(require_role("editor")),
    db: Session = Depends(get_db),
):
    approval = db.get(m.Approval, approval_id)
    if not approval or approval.tenant_id != user.tenant_id:
        raise HTTPException(status_code=404, detail="审核单不存在")
    if approval.status != "pending":
        raise HTTPException(status_code=400, detail="该审核单已处理")

    state = agent_graph.resume(
        db,
        tenant_id=user.tenant_id,
        thread_id=approval.thread_id,
        decision=payload.decision,
        reviewer=user.name,
        role=user.role,
    )
    return {"approval_id": approval_id, "status": state["status"], "output": state.get("final_output", "")}
