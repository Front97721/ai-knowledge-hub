"""Embedding 提供方：默认内置确定性 Mock（离线可跑），可切 OpenAI 兼容接口。"""
from __future__ import annotations

import hashlib
import math
import re

from backend.config import settings


class MockEmbedding:
    """字符 n-gram  hashing 向量。

    演示用：相同/相近文本得到相近向量，足够跑通混合检索与 RRF；
    生产替换为 bge-m3 / text-embedding-3-small，接口不变。
    """

    def __init__(self, dim: int = 256):
        self.dim = dim

    @staticmethod
    def _tokens(text: str) -> list[str]:
        text = text.lower()
        words = re.findall(r"[a-z0-9]+", text)
        cn = re.findall(r"[\u4e00-\u9fff]", text)
        tokens = list(words)
        tokens.extend(cn)
        tokens.extend("".join(pair) for pair in zip(cn, cn[1:]))
        return tokens or ["<empty>"]

    def embed(self, text: str) -> list[float]:
        vec = [0.0] * self.dim
        for tok in self._tokens(text):
            h = int.from_bytes(hashlib.md5(tok.encode("utf-8")).digest()[:4], "big")
            idx = h % self.dim
            sign = 1.0 if (h >> 8) & 1 else -1.0
            vec[idx] += sign * (1.0 + 0.5 * min(len(tok), 8) / 8)
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]

    def embed_batch(self, texts: list[str]) -> list[list[float]]:
        return [self.embed(t) for t in texts]


class OpenAIEmbedding:
    """OpenAI 兼容 /embeddings 接口。"""

    def __init__(self, model: str = "text-embedding-3-small", base_url: str | None = None, api_key: str | None = None):
        import httpx

        self.model = model
        self.base_url = (base_url or settings.openai_base_url).rstrip("/")
        self.api_key = api_key or settings.openai_api_key
        self._client = httpx.Client(
            base_url=self.base_url,
            headers={"Authorization": f"Bearer {self.api_key}"},
            timeout=30,
        )

    def embed(self, text: str) -> list[float]:
        return self.embed_batch([text])[0]

    def embed_batch(self, texts: list[str]) -> list[list[float]]:
        resp = self._client.post(
            "/embeddings", json={"model": self.model, "input": texts}
        )
        resp.raise_for_status()
        return [item["embedding"] for item in resp.json()["data"]]


def get_embedder():
    if settings.embedding_provider.lower() == "openai" and settings.openai_api_key:
        return OpenAIEmbedding()
    return MockEmbedding(dim=settings.embedding_dim)


def cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b:
        return 0.0
    n = min(len(a), len(b))
    dot = sum(a[i] * b[i] for i in range(n))
    na = math.sqrt(sum(v * v for v in a[:n]))
    nb = math.sqrt(sum(v * v for v in b[:n]))
    return dot / (na * nb) if na and nb else 0.0
