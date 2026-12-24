"""纯 Python BM25 实现，中文用字符 bigram，避免依赖 zhparser 也能跑通。"""
from __future__ import annotations

import math
import re
from collections import Counter


def tokenize(text: str) -> list[str]:
    text = text.lower()
    words = re.findall(r"[a-z0-9]+", text)
    cn = re.findall(r"[\u4e00-\u9fff]", text)
    return words + cn + ["".join(p) for p in zip(cn, cn[1:])]


class BM25:
    """Okapi BM25，k1=1.5、b=0.75。"""

    def __init__(self, k1: float = 1.5, b: float = 0.75):
        self.k1 = k1
        self.b = b
        self.docs: dict[str, list[str]] = {}
        self.df: Counter[str] = Counter()
        self.avg_len = 0.0

    def index(self, docs: dict[str, str]) -> None:
        self.docs = {doc_id: tokenize(text) for doc_id, text in docs.items()}
        self.df = Counter()
        for tokens in self.docs.values():
            self.df.update(set(tokens))
        total = sum(len(t) for t in self.docs.values())
        self.avg_len = total / max(len(self.docs), 1)

    def search(self, query: str, top_k: int = 50) -> list[str]:
        q_tokens = tokenize(query)
        n = max(len(self.docs), 1)
        scores: list[tuple[str, float]] = []
        for doc_id, tokens in self.docs.items():
            tf = Counter(tokens)
            length = len(tokens)
            score = 0.0
            for tok in q_tokens:
                freq = tf.get(tok, 0)
                if not freq:
                    continue
                df = self.df.get(tok, 0)
                idf = math.log(1 + (n - df + 0.5) / (df + 0.5))
                denom = freq + self.k1 * (1 - self.b + self.b * length / max(self.avg_len, 1))
                score += idf * (freq * (self.k1 + 1)) / denom
            if score > 0:
                scores.append((doc_id, score))
        scores.sort(key=lambda x: -x[1])
        return [doc_id for doc_id, _ in scores[:top_k]]
