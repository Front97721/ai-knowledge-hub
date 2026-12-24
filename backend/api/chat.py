"""RAG 问答（SSE）与 Agent 状态机 API。"""
from __future__ import annotations

import json
import uuid

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from backend.agent.graph import agent_graph
from backend.auth.deps import CurrentUser, get_current_user
from backend.db.base import get_db
from backend.rag.service import stream_answer
from backend.schemas import AgentResumeRequest, AgentRunRequest, ChatRequest

router = APIRouter(prefix="/api", tags=["问答与 Agent"])


@router.post("/chat")
def chat(
    payload: ChatRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    def events():
        for event in stream_answer(
            db,
            tenant_id=user.tenant_id,
            question=payload.question,
            kb_id=payload.kb_id,
            user_id=user.id,
        ):
            yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

    return StreamingResponse(events(), media_type="text/event-stream")


@router.post("/agent/run")
def run_agent(
    payload: AgentRunRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    state = agent_graph.run(
        db,
        tenant_id=user.tenant_id,
        thread_id=payload.thread_id or str(uuid.uuid4()),
        question=payload.question,
        kb_id=payload.kb_id,
        role=user.role,
        user_id=user.id,
    )
    return dict(state)


@router.post("/agent/{thread_id}/resume")
def resume_agent(
    thread_id: str,
    payload: AgentResumeRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        state = agent_graph.resume(
            db,
            tenant_id=user.tenant_id,
            thread_id=thread_id,
            decision=payload.decision,
            reviewer=user.name,
            role=user.role,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return dict(state)
