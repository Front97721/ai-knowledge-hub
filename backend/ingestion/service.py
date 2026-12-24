"""文档入库服务：内容哈希增量更新 + 向量化 + 索引 + 审计。"""
from __future__ import annotations

import hashlib
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.audit.service import write_audit
from backend.db import models as m
from backend.ingestion.chunker import semantic_chunk
from backend.ingestion.embeddings import get_embedder


@dataclass
class IngestResult:
    document_id: str
    status: str  # inserted / updated / unchanged
    chunks: int
    version: int


def ingest_text(
    db: Session,
    *,
    tenant_id: str,
    kb_id: str,
    title: str,
    content: str,
    source_url: str = "",
    source_type: str = "local",
    actor: str = "system",
) -> IngestResult:
    content_hash = hashlib.sha256(content.encode("utf-8")).hexdigest()
    stmt = select(m.Document).where(
        m.Document.tenant_id == tenant_id,
        m.Document.kb_id == kb_id,
        m.Document.source_url == source_url,
    )
    doc = db.execute(stmt).scalar_one_or_none()

    if doc and doc.content_hash == content_hash:
        return IngestResult(doc.id, "unchanged", 0, doc.version)

    embedder = get_embedder()
    chunks = semantic_chunk(content, source=source_url)
    vectors = embedder.embed_batch([c.content for c in chunks])

    if doc is None:
        doc = m.Document(
            tenant_id=tenant_id,
            kb_id=kb_id,
            title=title,
            source_url=source_url,
            source_type=source_type,
            content_hash=content_hash,
            status="active",
            version=1,
        )
        db.add(doc)
        db.flush()
        status = "inserted"
    else:
        db.execute(
            m.Chunk.__table__.update()
            .where(m.Chunk.doc_id == doc.id)
            .values(active=False)
        )
        doc.version += 1
        doc.content_hash = content_hash
        doc.title = title
        status = "updated"

    for chunk, vector in zip(chunks, vectors):
        db.add(
            m.Chunk(
                tenant_id=tenant_id,
                kb_id=kb_id,
                doc_id=doc.id,
                section_path=chunk.section_path,
                content=chunk.content,
                embedding=vector,
                token_count=chunk.token_count,
                hash=chunk.hash,
                page=chunk.page,
                active=True,
            )
        )

    write_audit(
        db,
        tenant_id=tenant_id,
        actor=actor,
        action="文档入库" if status == "inserted" else "文档更新",
        target=title,
        detail=f"{status} · {len(chunks)} 个分块 · v{doc.version}",
        source="doc",
        before={"version": doc.version - 1} if status == "updated" else None,
        after={"version": doc.version, "chunks": len(chunks)},
    )
    db.commit()
    return IngestResult(doc.id, status, len(chunks), doc.version)


def ingest_connector(
    db: Session,
    *,
    tenant_id: str,
    kb_id: str,
    connector,
    actor: str = "system",
) -> list[IngestResult]:
    """从任意连接器批量入库。"""
    results = []
    for meta in connector.list_documents():
        raw = connector.fetch(meta.doc_id)
        results.append(
            ingest_text(
                db,
                tenant_id=tenant_id,
                kb_id=kb_id,
                title=meta.title,
                content=raw.content,
                source_url=meta.source_url,
                source_type=meta.source_type,
                actor=actor,
            )
        )
    return results
