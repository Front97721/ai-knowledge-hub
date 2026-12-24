"""Rerank：交叉编码精排接口。默认内置轻量实现，生产可换 BGE-Reranker。"""
from __future__ import annotations

from backend.ingestion.embeddings import cosine_similarity, get_embedder
from backend.retrieval.bm25 import tokenize


class MockReranker:
    """关键词覆盖 + 向量相似度的线性组合，作为 BGE-Reranker 的离线替身。"""

    def __init__(self):
        self.embedder = get_embedder()

    def rerank(self, query: str, candidates: list[dict], top_n: int) -> list[dict]:
        q_tokens = set(tokenize(query))
        q_vec = self.embedder.embed(query)
        for item in candidates:
            tokens = set(tokenize(item["content"]))
            overlap = len(q_tokens & tokens) / max(len(q_tokens), 1)
            semantic = cosine_similarity(q_vec, item.get("embedding", []))
            item["rerank_score"] = round(0.6 * overlap + 0.4 * max(semantic, 0), 6)
        candidates.sort(key=lambda x: -x["rerank_score"])
        return candidates[:top_n]


class CrossEncoderReranker:
    """预留：本地 BGE-Reranker / 兼容 rerank API。"""

    def __init__(self, endpoint: str, model: str = "bge-reranker-v2-m3"):
        import httpx

        self.endpoint = endpoint.rstrip("/")
        self.model = model
        self._client = httpx.Client(timeout=30)

    def rerank(self, query: str, candidates: list[dict], top_n: int) -> list[dict]:
        resp = self._client.post(
            f"{self.endpoint}/rerank",
            json={
                "model": self.model,
                "query": query,
                "documents": [c["content"] for c in candidates],
            },
        )
        resp.raise_for_status()
        scores = [d["relevance_score"] for d in resp.json()["results"]]
        for item, score in zip(candidates, scores):
            item["rerank_score"] = score
        candidates.sort(key=lambda x: -x["rerank_score"])
        return candidates[:top_n]


def get_reranker():
    return MockReranker()
