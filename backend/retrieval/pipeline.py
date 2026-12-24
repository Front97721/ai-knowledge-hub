"""检索编排：双路召回 → RRF → Rerank → 带来源上下文。"""
from __future__ import annotations

from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import settings
from backend.db import models as m
from backend.ingestion.embeddings import get_embedder
from backend.retrieval.bm25 import BM25
from backend.retrieval.fusion import rrf
from backend.retrieval.rerank import get_reranker


@dataclass
class RetrievedChunk:
    chunk_id: str
    doc_id: str
    title: str
    section_path: str
    page: int
    content: str
    rrf_score: float = 0.0
    rerank_score: float = 0.0
    embedding: list[float] = field(default_factory=list)

    @property
    def reference(self) -> dict:
        return {
            "doc": self.title,
            "section": self.section_path,
            "page": self.page,
        }


def retrieve(
    db: Session,
    *,
    tenant_id: str,
    question: str,
    kb_id: str | None = None,
) -> list[RetrievedChunk]:
    stmt = select(m.Chunk, m.Document.title).join(
        m.Document, m.Chunk.doc_id == m.Document.id
    ).where(
        m.Chunk.tenant_id == tenant_id,
        m.Chunk.active.is_(True),
    )
    if kb_id:
        stmt = stmt.where(m.Chunk.kb_id == kb_id)
    rows = db.execute(stmt).all()
    if not rows:
        return []

    by_id: dict[str, RetrievedChunk] = {}
    corpus: dict[str, str] = {}
    for chunk, title in rows:
        by_id[chunk.id] = RetrievedChunk(
            chunk_id=chunk.id,
            doc_id=chunk.doc_id,
            title=title,
            section_path=chunk.section_path,
            page=chunk.page,
            content=chunk.content,
            embedding=chunk.embedding or [],
        )
        corpus[chunk.id] = (chunk.section_path + " " + chunk.content).strip()

    # 路 1：BM25 精确关键词召回
    bm25 = BM25()
    bm25.index(corpus)
    bm25_ranking = bm25.search(question, top_k=settings.bm25_top_k)

    # 路 2：向量语义召回
    q_vec = get_embedder().embed(question)
    from backend.ingestion.embeddings import cosine_similarity

    vector_scores = [
        (chunk_id, cosine_similarity(q_vec, item.embedding))
        for chunk_id, item in by_id.items()
    ]
    vector_scores = [x for x in vector_scores if x[1] > 0]
    vector_scores.sort(key=lambda x: -x[1])
    vector_ranking = [cid for cid, _ in vector_scores[: settings.vector_top_k]]

    # RRF 融合（不用归一化分数）
    fused = rrf([bm25_ranking, vector_ranking], k=settings.rrf_k)

    candidates = []
    for chunk_id, score in fused[: settings.rerank_top_n]:
        item = by_id[chunk_id]
        item.rrf_score = round(score, 6)
        candidates.append(
            {
                "chunk_id": chunk_id,
                "content": item.content,
                "embedding": item.embedding,
                "rrf_score": score,
            }
        )

    reranked = get_reranker().rerank(question, candidates, settings.context_top_n)
    result = []
    for cand in reranked:
        item = by_id[cand["chunk_id"]]
        item.rerank_score = cand.get("rerank_score", 0.0)
        result.append(item)
    return result


def build_context(chunks: list[RetrievedChunk], max_tokens: int | None = None) -> tuple[str, list[dict]]:
    """按 token 预算压缩上下文，并返回带编号的引用列表。"""
    budget = max_tokens or settings.max_context_tokens
    parts: list[str] = []
    refs: list[dict] = []
    used = 0
    for idx, item in enumerate(chunks, start=1):
        piece = f"[{idx}] {item.section_path}\n{item.content}"
        cost = len(piece) // 2
        if used + cost > budget:
            break
        parts.append(piece)
        refs.append({"id": idx, **item.reference})
        used += cost
    return "\n\n".join(parts), refs
