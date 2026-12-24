"""知识库 API：创建、入库、文档列表、纯检索调试。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.auth.deps import CurrentUser, get_current_user, require_role
from backend.db.base import get_db
from backend.db import models as m
from backend.ingestion.service import ingest_text
from backend.rag.service import search_only
from backend.schemas import IngestOut, IngestRequest, KBCreate, KBOut

router = APIRouter(prefix="/api/kb", tags=["知识库"])


@router.post("", response_model=KBOut)
def create_kb(
    payload: KBCreate,
    user: CurrentUser = Depends(require_role("editor")),
    db: Session = Depends(get_db),
):
    kb = m.KnowledgeBase(
        tenant_id=user.tenant_id,
        name=payload.name,
        source_type=payload.source_type,
        config=payload.config,
    )
    db.add(kb)
    db.commit()
    return KBOut(id=kb.id, name=kb.name, source_type=kb.source_type, version=kb.version)


@router.get("", response_model=list[KBOut])
def list_kb(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(
        select(m.KnowledgeBase, func.count(m.Document.id))
        .outerjoin(m.Document, m.Document.kb_id == m.KnowledgeBase.id)
        .where(m.KnowledgeBase.tenant_id == user.tenant_id)
        .group_by(m.KnowledgeBase.id)
    ).all()
    return [
        KBOut(
            id=kb.id,
            name=kb.name,
            source_type=kb.source_type,
            version=kb.version,
            doc_count=count,
        )
        for kb, count in rows
    ]


@router.post("/{kb_id}/ingest", response_model=IngestOut)
def ingest(
    kb_id: str,
    payload: IngestRequest,
    user: CurrentUser = Depends(require_role("editor")),
    db: Session = Depends(get_db),
):
    kb = db.get(m.KnowledgeBase, kb_id)
    if not kb or kb.tenant_id != user.tenant_id:
        raise HTTPException(status_code=404, detail="知识库不存在")
    result = ingest_text(
        db,
        tenant_id=user.tenant_id,
        kb_id=kb_id,
        title=payload.title,
        content=payload.content,
        source_url=payload.source_url,
        source_type=payload.source_type,
        actor=user.name,
    )
    return IngestOut(**result.__dict__)


@router.get("/{kb_id}/docs")
def list_docs(
    kb_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        select(m.Document)
        .where(m.Document.tenant_id == user.tenant_id, m.Document.kb_id == kb_id)
        .order_by(m.Document.updated_at.desc())
    ).scalars()
    return [
        {
            "id": d.id,
            "title": d.title,
            "source_type": d.source_type,
            "status": d.status,
            "version": d.version,
            "updated_at": d.updated_at.isoformat() if d.updated_at else None,
        }
        for d in rows
    ]


@router.post("/{kb_id}/search")
def search(
    kb_id: str,
    payload: dict,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    question = payload.get("question", "")
    if not question:
        raise HTTPException(status_code=400, detail="question 不能为空")
    return search_only(db, tenant_id=user.tenant_id, question=question, kb_id=kb_id)
