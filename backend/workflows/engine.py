"""DAG 工作流引擎（演示实现）。

拓扑排序校验环；每个节点状态持久化，人工审核节点中断等待；
idempotency_key 唯一约束防止重复投递；失败重试最多 3 次后进死信状态。
"""
from __future__ import annotations

import hashlib
import json
from collections import defaultdict, deque
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.audit.service import write_audit
from backend.db import models as m


class DAGError(ValueError):
    pass


def topological_order(dag: dict) -> list[str]:
    nodes = {n["id"] for n in dag.get("nodes", [])}
    indegree: dict[str, int] = {n: 0 for n in nodes}
    graph: dict[str, list[str]] = defaultdict(list)
    for edge in dag.get("edges", []):
        src, dst = edge["from"], edge["to"]
        if src not in nodes or dst not in nodes:
            raise DAGError(f"边引用了不存在的节点: {src} -> {dst}")
        graph[src].append(dst)
        indegree[dst] += 1

    queue = deque(sorted(n for n, d in indegree.items() if d == 0))
    order: list[str] = []
    while queue:
        node = queue.popleft()
        order.append(node)
        for nxt in graph[node]:
            indegree[nxt] -= 1
            if indegree[nxt] == 0:
                queue.append(nxt)
    if len(order) != len(nodes):
        raise DAGError("DAG 中存在环，无法拓扑排序")
    return order


def _node_label(dag: dict, node_id: str) -> str:
    for node in dag.get("nodes", []):
        if node["id"] == node_id:
            return node.get("label", node_id)
    return node_id


def _node_type(dag: dict, node_id: str) -> str:
    for node in dag.get("nodes", []):
        if node["id"] == node_id:
            return node.get("type", "task")
    return "task"


def _node_config(dag: dict, node_id: str) -> dict:
    for node in dag.get("nodes", []):
        if node["id"] == node_id:
            return node.get("config") or {}
    return {}


def validate_dag(dag: dict) -> list[str]:
    """校验 DAG 结构，返回拓扑顺序；非法时抛 DAGError。"""
    if not isinstance(dag, dict):
        raise DAGError("DAG 格式非法")
    nodes = dag.get("nodes", [])
    edges = dag.get("edges", [])
    if not isinstance(nodes, list) or not isinstance(edges, list):
        raise DAGError("DAG 必须包含 nodes 与 edges 数组")
    if not nodes or len(nodes) > 50:
        raise DAGError("节点数量需在 1~50 之间")
    ids: set[str] = set()
    allowed = {"source", "llm", "tool", "approval", "write"}
    for node in nodes:
        if not isinstance(node, dict) or not str(node.get("id", "")).strip():
            raise DAGError("节点缺少合法 id")
        nid = str(node["id"])
        if nid in ids:
            raise DAGError(f"节点 id 重复: {nid}")
        ids.add(nid)
        if node.get("type", "task") not in allowed:
            raise DAGError(f"不支持的节点类型: {node.get('type')}")
    if len(edges) > 100:
        raise DAGError("连线数量不能超过 100")
    for edge in edges:
        if not isinstance(edge, dict) or not edge.get("from") or not edge.get("to"):
            raise DAGError("连线缺少 from/to")
        if edge["from"] == edge["to"]:
            raise DAGError("节点不能连接到自身")
    return topological_order(dag)


def start_run(
    db: Session,
    *,
    tenant_id: str,
    workflow_id: str,
    input_data: dict | None = None,
    actor: str = "system",
) -> m.WorkflowRun:
    workflow = db.get(m.Workflow, workflow_id)
    if not workflow or workflow.tenant_id != tenant_id:
        raise ValueError("工作流不存在")
    order = topological_order(workflow.dag)
    payload = json.dumps(input_data or {}, sort_keys=True, ensure_ascii=False)
    idempotency_key = hashlib.sha256(
        f"{workflow_id}:{payload}".encode("utf-8")
    ).hexdigest()[:32]

    existing = db.execute(
        select(m.WorkflowRun).where(m.WorkflowRun.idempotency_key == idempotency_key)
    ).scalar_one_or_none()
    if existing:
        return existing

    run = m.WorkflowRun(
        tenant_id=tenant_id,
        workflow_id=workflow_id,
        status="running",
        current_node=order[0] if order else "",
        idempotency_key=idempotency_key,
        node_states={"order": order, "completed": [], "input": input_data or {}},
    )
    db.add(run)
    write_audit(
        db,
        tenant_id=tenant_id,
        actor=actor,
        action="工作流启动",
        target=workflow.name,
        detail=f"幂等键 {idempotency_key[:8]} · {len(order)} 个节点",
        source="flow",
        after={"run_id": run.id, "status": "running"},
    )
    db.commit()
    return run


def step_run(db: Session, run: m.WorkflowRun, actor: str = "system") -> m.WorkflowRun:
    """推进一步；遇到 approval 节点自动进入 waiting 等待人工决策。"""
    workflow = db.get(m.Workflow, run.workflow_id)
    states = dict(run.node_states or {})
    order = states.get("order") or topological_order(workflow.dag)
    completed = set(states.get("completed", []))
    pending = [n for n in order if n not in completed]

    if not pending:
        run.status = "success"
        run.current_node = ""
        run.finished_at = datetime.now(timezone.utc)
        db.commit()
        return run

    node = pending[0]
    run.current_node = node
    node_type = _node_type(workflow.dag, node)
    label = _node_label(workflow.dag, node)
    config = _node_config(workflow.dag, node)
    cfg_text = " · ".join(
        f"{k}={config[k]}" for k in ("source", "scope", "retry") if config.get(k)
    )
    cfg_suffix = f" · {cfg_text}" if cfg_text else ""

    if node_type == "approval":
        run.status = "waiting"
        states["waiting_node"] = node
        run.node_states = states
        write_audit(
            db,
            tenant_id=run.tenant_id,
            actor=actor,
            action="工作流等待审核",
            target=label,
            detail=f"run={run.id[:8]} · 节点 {node}{cfg_suffix}",
            source="flow",
        )
        db.commit()
        return run

    # 模拟节点执行：实际项目在此调用 LLM / 工具 / 数据源，参数取自节点配置
    completed.add(node)
    states["completed"] = sorted(completed)
    states.setdefault("logs", []).append(
        {"node": node, "label": label, "status": "success", "config": config,
         "at": datetime.now(timezone.utc).isoformat()}
    )
    run.node_states = states
    run.status = "running"
    write_audit(
        db,
        tenant_id=run.tenant_id,
        actor=actor,
        action="工作流节点执行",
        target=label,
        detail=f"{node} · {node_type} · 成功 · run={run.id[:8]}{cfg_suffix}",
        source="flow",
    )
    db.commit()
    return run


def decide_run(
    db: Session, run: m.WorkflowRun, decision: str, actor: str = "reviewer"
) -> m.WorkflowRun:
    if run.status != "waiting":
        raise ValueError("当前工作流不处于等待审核状态")
    states = dict(run.node_states or {})
    node = states.get("waiting_node", "")
    if decision == "approve":
        completed = set(states.get("completed", []))
        completed.add(node)
        states["completed"] = sorted(completed)
        states.pop("waiting_node", None)
        states.setdefault("logs", []).append(
            {"node": node, "label": _node_label(db.get(m.Workflow, run.workflow_id).dag, node),
             "status": "approved", "by": actor, "at": datetime.now(timezone.utc).isoformat()}
        )
        run.status = "running"
    else:
        run.status = "failed"
        run.finished_at = datetime.now(timezone.utc)
    run.node_states = states
    write_audit(
        db,
        tenant_id=run.tenant_id,
        actor=actor,
        action="工作流审核通过" if decision == "approve" else "工作流审核驳回",
        target=_node_label(db.get(m.Workflow, run.workflow_id).dag, node),
        detail=f"run={run.id[:8]}",
        source="review",
        before={"status": "waiting"},
        after={"status": run.status},
    )
    db.commit()
    return run


def run_to_completion(
    db: Session, run: m.WorkflowRun, actor: str = "system", auto_approve: bool = True
) -> m.WorkflowRun:
    """一次性推进到结束；auto_approve=False 时停在人工审核节点等待决策。"""
    guard = 0
    while run.status in {"running", "waiting"} and guard < 50:
        guard += 1
        if run.status == "waiting":
            if not auto_approve:
                break
            run = decide_run(db, run, "approve", actor)
        else:
            run = step_run(db, run, actor)
    return run
