"""LangGraph 风格状态机（内置实现，与 StateGraph 节点/边/中断语义对齐）。

节点：classify_intent → retrieve → plan → draft → [interrupt_before: write]
      → execute_tool → finalize
条件边：needs_write ? approve : finalize；resume 从 interrupt 节点继续。
若安装 langgraph，可把各 node 函数直接注册进 StateGraph，语义不变。
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from backend.agent import checkpointer
from backend.agent.state import AgentState
from backend.audit.service import write_audit
from backend.db import models as m
from backend.mcp.gateway import gateway
from backend.rag.generator import MockLLM
from backend.retrieval.pipeline import build_context, retrieve

WRITE_HINTS = ("写入", "更新客户", "归档", "录入", "批量", "存到", "建表")


class AgentGraph:
    def __init__(self):
        self.gateway = gateway

    # ---------- 节点 ----------
    def classify_intent(self, state: AgentState) -> AgentState:
        q = state["question"]
        state["intent"] = "write" if any(h in q for h in WRITE_HINTS) else "qa"
        state["current_node"] = "classify_intent"
        return state

    def retrieve(self, db: Session, state: AgentState) -> AgentState:
        chunks = retrieve(
            db,
            tenant_id=state["tenant_id"],
            question=state["question"],
            kb_id=state.get("kb_id"),
        )
        state["retrieved_docs"] = [c.reference | {"content": c.content[:200]} for c in chunks]
        state["current_node"] = "retrieve"
        return state

    def plan(self, state: AgentState) -> AgentState:
        if state["intent"] == "write":
            state["tool_calls"] = [
                {
                    "tool": "feishu_bitable_create_records",
                    "params": {
                        "app_token": "demo_app",
                        "table_id": "customer_profile",
                        "records": [{"客户": "客户A", "来源": "官网表单"}],
                    },
                    "reason": "用户要求把抽取结果写入业务表",
                }
            ]
        state["current_node"] = "plan"
        return state

    def draft(self, state: AgentState) -> AgentState:
        parts: list[str] = []
        refs: list[dict] = []
        for idx, doc in enumerate(state.get("retrieved_docs", []), start=1):
            parts.append(f"[{idx}] {doc.get('section', '')}\n{doc.get('content', '')}")
            refs.append(
                {
                    "id": idx,
                    "doc": doc.get("doc", ""),
                    "section": doc.get("section", ""),
                    "page": doc.get("page", 0),
                }
            )
        context = "\n\n".join(parts)
        llm = MockLLM()
        state["draft"] = llm.build_answer(state["question"], context, refs)
        state["risk_note"] = (
            "检测到 1 处低置信度字段（客户C 电话），建议核实后写入；"
            "批准后将写入飞书多维表格并记录审计日志。"
            if state["intent"] == "write"
            else ""
        )
        state["current_node"] = "draft"
        return state

    def interrupt_for_approval(self, db: Session, state: AgentState) -> AgentState:
        """interrupt_before('execute_tool')：写库前必须人工确认。"""
        approval = m.Approval(
            tenant_id=state["tenant_id"],
            thread_id=state["thread_id"],
            title=state["question"][:40],
            draft=state["draft"],
            risk_note=state["risk_note"],
            tool_name=state["tool_calls"][0]["tool"] if state.get("tool_calls") else "",
            tool_params=state["tool_calls"][0]["params"] if state.get("tool_calls") else {},
            status="pending",
        )
        db.add(approval)
        db.flush()
        state["approval_id"] = approval.id
        state["pending_approval"] = True
        state["status"] = "interrupted"
        state["current_node"] = "approval_gate"
        write_audit(
            db,
            tenant_id=state["tenant_id"],
            actor="agent",
            action="等待人工审核",
            target=state["question"][:40],
            detail=state["risk_note"],
            source="flow",
        )
        return state

    def execute_tool(self, db: Session, state: AgentState, role: str, user_id: str) -> AgentState:
        outputs = []
        for call in state.get("tool_calls", []):
            result = self.gateway.call(
                db,
                name=call["tool"],
                params=call["params"],
                tenant_id=state["tenant_id"],
                user_id=user_id,
                role=role,
                actor=user_id or "system",
                idempotency_key=f"{state['thread_id']}:{call['tool']}",
            )
            outputs.append(
                {
                    "tool": call["tool"],
                    "status": result.status,
                    "data": result.data,
                    "duration_ms": result.duration_ms,
                }
            )
        state["tool_calls"] = outputs
        state["current_node"] = "execute_tool"
        return state

    def finalize(self, state: AgentState) -> AgentState:
        state["final_output"] = state.get("draft", "")
        state["status"] = "success"
        state["pending_approval"] = False
        state["current_node"] = "finalize"
        return state

    # ---------- 编排 ----------
    def run(
        self,
        db: Session,
        *,
        tenant_id: str,
        thread_id: str,
        question: str,
        kb_id: str | None = None,
        role: str = "viewer",
        user_id: str = "",
    ) -> AgentState:
        state: AgentState = {
            "tenant_id": tenant_id,
            "thread_id": thread_id,
            "question": question,
            "kb_id": kb_id or "",
            "retrieved_docs": [],
            "tool_calls": [],
            "draft": "",
            "final_output": "",
            "status": "running",
            "pending_approval": False,
        }
        state = self.classify_intent(state)
        state = self.retrieve(db, state)
        state = self.plan(state)
        state = self.draft(state)

        if state["intent"] == "write":
            state = self.interrupt_for_approval(db, state)
            checkpointer.save(db, state)
        else:
            state = self.finalize(state)
            checkpointer.save(db, state)

        write_audit(
            db,
            tenant_id=tenant_id,
            actor=user_id or "system",
            action="Agent 运行",
            target=question[:40],
            detail=f"intent={state['intent']} · status={state['status']}",
            source="flow",
        )
        db.commit()
        return state

    def resume(
        self,
        db: Session,
        *,
        tenant_id: str,
        thread_id: str,
        decision: str,
        reviewer: str = "",
        role: str = "admin",
    ) -> AgentState:
        state = checkpointer.load(db, tenant_id, thread_id)
        if not state or state.get("status") != "interrupted":
            raise ValueError("没有可恢复的中断会话")

        approval = db.get(m.Approval, state["approval_id"])
        approval.status = "approved" if decision == "approve" else "rejected"
        approval.reviewer = reviewer
        from datetime import datetime, timezone

        approval.reviewed_at = datetime.now(timezone.utc)

        if decision == "approve":
            state = self.execute_tool(db, state, role=role, user_id=reviewer)
            state = self.finalize(state)
        else:
            state["status"] = "rejected"
            state["final_output"] = "审核驳回，未执行写库操作。"
            state["current_node"] = "rejected"

        checkpointer.save(db, state)
        write_audit(
            db,
            tenant_id=tenant_id,
            actor=reviewer or "reviewer",
            action="审核通过" if decision == "approve" else "审核驳回",
            target=approval.title,
            detail=state["final_output"][:120],
            source="review",
            before={"status": "pending"},
            after={"status": approval.status},
        )
        db.commit()
        return state


agent_graph = AgentGraph()
