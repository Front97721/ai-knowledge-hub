"""工作流 API：定义、DAG 持久化、触发、逐步执行、人工决策与续跑。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.auth.deps import CurrentUser, get_current_user, require_role
from backend.db.base import get_db
from backend.db import models as m
from backend.schemas import ApprovalDecision, WorkflowCreate, WorkflowRunOut
from backend.workflows.engine import (
    DAGError,
    decide_run,
    run_to_completion,
    start_run,
    step_run,
    validate_dag,
)

router = APIRouter(prefix="/api/workflows", tags=["工作流"])


def _normalize_dag(dag: dict) -> dict:
    """规范化节点坐标与配置，保证落库结构一致。"""
    nodes = []
    for raw in dag.get("nodes", []):
        node = {
            "id": str(raw["id"]),
            "type": str(raw.get("type", "task")),
            "label": str(raw.get("label") or raw["id"])[:80],
            "x": max(0, min(4000, float(raw.get("x", 60)))),
            "y": max(0, min(4000, float(raw.get("y", 40)))),
            "config": raw.get("config") if isinstance(raw.get("config"), dict) else {},
        }
        nodes.append(node)
    edges = [
        {"from": str(e["from"]), "to": str(e["to"])}
        for e in dag.get("edges", [])
        if e.get("from") and e.get("to")
    ]
    return {"nodes": nodes, "edges": edges}


@router.post("")
def create_workflow(
    payload: WorkflowCreate,
    user: CurrentUser = Depends(require_role("editor")),
    db: Session = Depends(get_db),
):
    try:
        order = validate_dag(payload.dag)
    except DAGError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    wf = m.Workflow(
        tenant_id=user.tenant_id,
        name=payload.name.strip()[:80],
        dag=_normalize_dag(payload.dag),
        cron=payload.cron,
        enabled=payload.enabled,
    )
    db.add(wf)
    db.flush()
    from backend.audit.service import write_audit
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="新建工作流",
        target=wf.name, detail=f"{len(wf.dag['nodes'])} 个节点 · {len(wf.dag['edges'])} 条连线",
        source="flow", after={"dag": wf.dag},
    )
    db.commit()
    return {"id": wf.id, "name": wf.name, "enabled": wf.enabled, "cron": wf.cron, "dag": wf.dag, "order": order}


@router.get("")
def list_workflows(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(m.Workflow).filter(m.Workflow.tenant_id == user.tenant_id).all()
    return [
        {"id": w.id, "name": w.name, "cron": w.cron, "enabled": w.enabled,
         "nodes": len(w.dag.get("nodes", [])), "dag": w.dag}
        for w in rows
    ]


@router.patch("/{workflow_id}")
def update_workflow(
    workflow_id: str,
    payload: dict,
    user: CurrentUser = Depends(require_role("editor")),
    db: Session = Depends(get_db),
):
    wf = db.get(m.Workflow, workflow_id)
    if not wf or wf.tenant_id != user.tenant_id:
        raise HTTPException(status_code=404, detail="工作流不存在")
    from backend.audit.service import write_audit
    before = {"enabled": wf.enabled, "cron": wf.cron, "dag": wf.dag}

    if isinstance(payload.get("name"), str) and payload["name"].strip():
        wf.name = payload["name"].strip()[:80]
    if isinstance(payload.get("enabled"), bool):
        wf.enabled = payload["enabled"]
    if isinstance(payload.get("cron"), str):
        wf.cron = payload["cron"]

    changed_detail = []
    if isinstance(payload.get("dag"), dict):
        try:
            validate_dag(payload["dag"])
        except DAGError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        wf.dag = _normalize_dag(payload["dag"])
        changed_detail.append(f"{len(wf.dag['nodes'])} 节点 / {len(wf.dag['edges'])} 连线")
    else:
        labels = payload.get("node_labels") or {}
        if isinstance(labels, dict) and labels:
            dag = dict(wf.dag)
            nodes = []
            for node in dag.get("nodes", []):
                node = dict(node)
                if node.get("id") in labels:
                    node["label"] = str(labels[node["id"]])
                nodes.append(node)
            dag["nodes"] = nodes
            wf.dag = dag
            changed_detail.append(f"更新 {len(labels)} 个节点名称")

    db.flush()
    detail = "；".join([
        f"启用状态 {wf.enabled}",
        f"调度 {wf.cron or '手动'}",
        *changed_detail,
    ])
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="更新工作流配置",
        target=wf.name, detail=detail,
        source="flow", before={"enabled": before["enabled"], "cron": before["cron"], "dag": before["dag"]},
        after={"enabled": wf.enabled, "cron": wf.cron, "dag": wf.dag},
    )
    db.commit()
    return {"id": wf.id, "name": wf.name, "enabled": wf.enabled, "cron": wf.cron, "dag": wf.dag}


@router.delete("/{workflow_id}")
def delete_workflow(
    workflow_id: str,
    user: CurrentUser = Depends(require_role("editor")),
    db: Session = Depends(get_db),
):
    wf = db.get(m.Workflow, workflow_id)
    if not wf or wf.tenant_id != user.tenant_id:
        raise HTTPException(status_code=404, detail="工作流不存在")
    from backend.audit.service import write_audit
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="删除工作流",
        target=wf.name, detail=f"{len(wf.dag.get('nodes', []))} 个节点",
        source="flow", before={"dag": wf.dag},
    )
    db.query(m.WorkflowRun).filter(m.WorkflowRun.workflow_id == workflow_id).delete(synchronize_session=False)
    db.delete(wf)
    db.commit()
    return {"deleted": workflow_id}


def _run_out(run: m.WorkflowRun) -> dict:
    return {
        "id": run.id,
        "workflow_id": run.workflow_id,
        "status": run.status,
        "current_node": run.current_node,
        "idempotency_key": run.idempotency_key,
        "node_states": run.node_states,
    }


@router.post("/{workflow_id}/run", response_model=WorkflowRunOut)
def run_workflow(
    workflow_id: str,
    auto_approve: bool = True,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        run = start_run(db, tenant_id=user.tenant_id, workflow_id=workflow_id, actor=user.name)
        run = run_to_completion(db, run, actor=user.name, auto_approve=auto_approve)
    except (ValueError, DAGError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return WorkflowRunOut(**_run_out(run))


@router.get("/runs")
def list_runs(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(m.WorkflowRun)
        .filter(m.WorkflowRun.tenant_id == user.tenant_id)
        .order_by(m.WorkflowRun.started_at.desc())
        .limit(50)
        .all()
    )
    return [
        {
            "id": r.id,
            "workflow_id": r.workflow_id,
            "status": r.status,
            "current_node": r.current_node,
            "node_states": r.node_states,
            "started_at": r.started_at.isoformat() if r.started_at else None,
        }
        for r in rows
    ]


@router.post("/runs/{run_id}/step")
def step(
    run_id: str,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = db.get(m.WorkflowRun, run_id)
    if not run or run.tenant_id != user.tenant_id:
        raise HTTPException(status_code=404, detail="运行实例不存在")
    run = step_run(db, run, actor=user.name)
    return _run_out(run)


@router.post("/runs/{run_id}/decide")
def decide(
    run_id: str,
    payload: ApprovalDecision,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = db.get(m.WorkflowRun, run_id)
    if not run or run.tenant_id != user.tenant_id:
        raise HTTPException(status_code=404, detail="运行实例不存在")
    try:
        run = decide_run(db, run, payload.decision, actor=user.name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _run_out(run)


@router.post("/runs/{run_id}/resume")
def resume(
    run_id: str,
    payload: ApprovalDecision,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """人工决策后自动推进剩余节点，遇到下一个审核节点再次中断。"""
    run = db.get(m.WorkflowRun, run_id)
    if not run or run.tenant_id != user.tenant_id:
        raise HTTPException(status_code=404, detail="运行实例不存在")
    try:
        run = decide_run(db, run, payload.decision, actor=user.name)
        if payload.decision == "approve":
            run = run_to_completion(db, run, actor=user.name, auto_approve=False)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _run_out(run)
