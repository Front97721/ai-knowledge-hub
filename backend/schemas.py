"""Pydantic 请求/响应模型：API 契约与技术方案第 6 章对应。"""
from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    email: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    name: str


class UserOut(BaseModel):
    id: str
    email: str
    name: str
    role: str


class ForgotPasswordRequest(BaseModel):
    email: str


class ForgotPasswordResponse(BaseModel):
    ok: bool = True
    message: str
    demo_code: str | None = None
    resend_after: int = 0


class ResetPasswordRequest(BaseModel):
    email: str
    code: str
    new_password: str


class KBCreate(BaseModel):
    name: str
    source_type: str = "local"
    config: dict = Field(default_factory=dict)


class KBOut(BaseModel):
    id: str
    name: str
    source_type: str
    version: int
    doc_count: int = 0


class IngestRequest(BaseModel):
    title: str
    content: str
    source_url: str = ""
    source_type: str = "local"


class IngestOut(BaseModel):
    document_id: str
    status: str
    chunks: int
    version: int


class ChatRequest(BaseModel):
    question: str
    kb_id: str | None = None
    thread_id: str | None = None


class AgentRunRequest(BaseModel):
    question: str
    thread_id: str
    kb_id: str | None = None


class AgentResumeRequest(BaseModel):
    decision: str = Field(pattern="^(approve|reject)$")


class ToolRegisterRequest(BaseModel):
    name: str
    description: str
    input_schema: dict
    required_permission: str = "viewer"
    timeout_ms: int = 5000


class ToolCallRequest(BaseModel):
    name: str
    params: dict
    idempotency_key: str = ""


class WorkflowCreate(BaseModel):
    name: str
    dag: dict
    cron: str = ""
    enabled: bool = True


class WorkflowRunOut(BaseModel):
    id: str
    workflow_id: str
    status: str
    current_node: str
    idempotency_key: str
    node_states: dict | None = None


class ApprovalDecision(BaseModel):
    decision: str = Field(pattern="^(approve|reject)$")


class SkillOut(BaseModel):
    id: str
    name: str
    type: str
    description: str
    price_per_call: float
    enabled: bool
    call_count: int


class AuditOut(BaseModel):
    id: int
    actor: str
    action: str
    target: str
    detail: str
    source: str
    created_at: datetime


class MetricsOut(BaseModel):
    chats: int = 0
    tool_calls: int = 0
    approvals_pending: int = 0
    documents: int = 0
    audit_by_source: dict[str, int] = Field(default_factory=dict)
    skills: dict[str, Any] = Field(default_factory=dict)
