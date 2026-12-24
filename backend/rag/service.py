"""问答服务：检索 → 上下文 → 流式生成 → 埋点。"""
from __future__ import annotations

import time
from collections.abc import Iterator
from datetime import date

from sqlalchemy.orm import Session

from backend.db import models as m
from backend.rag.generator import get_llm
from backend.retrieval.pipeline import build_context, retrieve


def _bump_metric(db: Session, tenant_id: str, kind: str, meta: dict, value: float = 1) -> None:
    row = (
        db.query(m.MetricEvent)
        .filter(m.MetricEvent.tenant_id == tenant_id, m.MetricEvent.kind == kind)
        .all()
    )
    for item in row:
        if (item.meta or {}) == meta:
            item.value = float(item.value or 0) + value
            return
    db.add(m.MetricEvent(tenant_id=tenant_id, kind=kind, value=value, meta=meta))


def stream_answer(
    db: Session,
    *,
    tenant_id: str,
    question: str,
    kb_id: str | None = None,
    user_id: str = "",
) -> Iterator[dict]:
    t0 = time.perf_counter()
    chunks = retrieve(db, tenant_id=tenant_id, question=question, kb_id=kb_id)
    context, refs = build_context(chunks)
    llm = get_llm()
    latency_ms = round((time.perf_counter() - t0) * 1000)

    # 首帧把引用与真实检索统计一次性送给前端，后续逐 token 推送
    yield {
        "delta": "", "refs": refs,
        "stats": {"chunks": len(chunks), "used": len(refs), "latency_ms": latency_ms,
                  "kb_id": kb_id or "all"},
    }

    usage = {"prompt_tokens": len(context) // 2, "completion_tokens": 0}
    for event in llm.stream(question, context, refs):
        if event.get("event") == "done":
            usage = event.get("usage", usage)
            continue
        yield event

    # 真实埋点：问答、当日趋势、来源、热门问题、成本；无命中则记零结果查询
    q = question.strip()[:80]
    db.add(m.MetricEvent(
        tenant_id=tenant_id, kind="chat", value=1,
        meta={"question": q, "refs": len(refs), "user_id": user_id},
    ))
    today = date.today().strftime("%m-%d")
    daily = (
        db.query(m.MetricEvent)
        .filter(m.MetricEvent.tenant_id == tenant_id, m.MetricEvent.kind == "chat_daily")
        .all()
    )
    hit = next((e for e in daily if (e.meta or {}).get("label") == today), None)
    if hit:
        hit.value = float(hit.value or 0) + 1
    else:
        db.add(m.MetricEvent(tenant_id=tenant_id, kind="chat_daily", value=1, meta={"label": today, "cache": 0}))
    _bump_metric(db, tenant_id, "search_source", {"label": "问答工作台"})
    _bump_metric(db, tenant_id, "chat_question", {"question": q})
    _bump_metric(db, tenant_id, "cost", {"label": "大模型"}, 0.3)
    if not refs:
        _bump_metric(db, tenant_id, "zero_query", {"question": q, "tag": "零结果", "hint": "暂无相关知识，建议补充文档"})
    db.commit()
    yield {"event": "done", "usage": usage}


def search_only(db: Session, *, tenant_id: str, question: str, kb_id: str | None = None) -> dict:
    """调试接口：只看检索链路结果，不调用 LLM。"""
    chunks = retrieve(db, tenant_id=tenant_id, question=question, kb_id=kb_id)
    return {
        "chunks": [
            {
                "chunk_id": c.chunk_id,
                "title": c.title,
                "section": c.section_path,
                "page": c.page,
                "content": c.content,
                "rrf_score": c.rrf_score,
                "rerank_score": c.rerank_score,
                "reference": c.reference,
            }
            for c in chunks
        ]
    }
