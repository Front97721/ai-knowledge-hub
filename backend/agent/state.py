"""AgentState 定义，对应技术方案 4.4 的 TypedDict。"""
from __future__ import annotations

from typing import TypedDict


class AgentState(TypedDict, total=False):
    tenant_id: str
    thread_id: str
    question: str
    intent: str  # qa / write / chat
    kb_id: str
    retrieved_docs: list[dict]
    tool_calls: list[dict]
    draft: str
    risk_note: str
    pending_approval: bool
    approval_id: str
    final_output: str
    status: str  # running / interrupted / success / rejected
    current_node: str
