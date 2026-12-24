"""LLM 生成：默认离线 Mock，可切 OpenAI 兼容接口；统一 stream 接口。"""
from __future__ import annotations

import json
import re

import httpx

from backend.config import settings
from backend.rag.prompts import NO_CONTEXT_ANSWER, SYSTEM_PROMPT


class MockLLM:
    """基于检索片段抽取式生成，保证零 API Key 也能演示带引用回答。"""

    def build_answer(self, question: str, context: str, refs: list[dict]) -> str:
        if not refs:
            return NO_CONTEXT_ANSWER
        q_tokens = set(re.findall(r"[\u4e00-\u9fff]{2,}|[a-z0-9]+", question.lower()))
        candidates: list[tuple[int, str, int]] = []
        for block in context.split("\n\n"):
            id_match = re.match(r"\[(\d+)\]", block)
            if not id_match:
                continue
            ref_id = int(id_match.group(1))
            body = block.split("\n", 1)[-1]
            for sentence in re.split(r"(?<=[。！？])", body):
                sentence = sentence.strip()
                if len(sentence) < 8:
                    continue
                overlap = len(q_tokens & set(re.findall(r"[\u4e00-\u9fff]{2,}|[a-z0-9]+", sentence.lower())))
                candidates.append((overlap, sentence, ref_id))

        if not candidates:
            return NO_CONTEXT_ANSWER
        candidates.sort(key=lambda x: -x[0])
        picked = candidates[:4]
        lines = ["根据知识库资料："] if len(picked) > 1 else []
        lines += [f"- {sentence} [{ref_id}]" for _, sentence, ref_id in picked]
        return "\n".join(lines)

    def stream(self, question: str, context: str, refs: list[dict]):
        answer = self.build_answer(question, context, refs)
        for i in range(0, len(answer), 3):
            yield {"delta": answer[i : i + 3], "refs": []}
        yield {"event": "done", "usage": {"prompt_tokens": len(context) // 2, "completion_tokens": len(answer) // 2}}


class OpenAILLM:
    """OpenAI 兼容 Chat Completions SSE。"""

    def __init__(self, model: str | None = None, api_key: str | None = None, base_url: str | None = None):
        self.model = model or settings.llm_model
        self._client = httpx.Client(
            base_url=(base_url or settings.openai_base_url).rstrip("/"),
            headers={
                "Authorization": f"Bearer {api_key or settings.openai_api_key}",
                "Content-Type": "application/json",
            },
            timeout=60,
        )

    def stream(self, question: str, context: str, refs: list[dict]):
        prompt = SYSTEM_PROMPT.format(context=context, question=question)
        with self._client.stream(
            "POST",
            "/chat/completions",
            json={"model": self.model, "messages": [{"role": "user", "content": prompt}], "stream": True},
        ) as resp:
            resp.raise_for_status()
            for line in resp.iter_lines():
                if not line or not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    break
                chunk = json.loads(data)
                delta = chunk["choices"][0].get("delta", {}).get("content", "")
                if delta:
                    yield {"delta": delta, "refs": []}
        yield {"event": "done", "usage": {"prompt_tokens": len(prompt) // 2, "completion_tokens": 0}}


def get_llm():
    if settings.llm_provider.lower() == "openai" and settings.openai_api_key:
        return OpenAILLM()
    return MockLLM()
