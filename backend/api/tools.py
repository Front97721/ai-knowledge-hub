"""MCP 工具网关 API。"""
from __future__ import annotations

import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.auth.deps import CurrentUser, get_current_user
from backend.db.base import get_db
from backend.mcp.gateway import ToolError, ToolSpec, gateway
from backend.schemas import ToolCallRequest, ToolRegisterRequest

router = APIRouter(prefix="/api/tools", tags=["MCP 工具"])


@router.get("")
def list_tools(user: CurrentUser = Depends(get_current_user)):
    return {"tools": gateway.list_tools()}


@router.post("/register")
def register_tool(
    payload: ToolRegisterRequest,
    user: CurrentUser = Depends(get_current_user),
):
    def http_handler(params: dict, ctx: dict) -> dict:
        response = httpx.post(payload.name, json=params, timeout=5)
        response.raise_for_status()
        return response.json()

    gateway.register(
        ToolSpec(
            name=payload.name,
            description=payload.description,
            input_schema=payload.input_schema,
            required_permission=payload.required_permission,
            timeout_ms=payload.timeout_ms,
            handler=http_handler,
        )
    )
    return {"registered": payload.name}


@router.post("/call")
def call_tool(
    payload: ToolCallRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        result = gateway.call(
            db,
            name=payload.name,
            params=payload.params,
            tenant_id=user.tenant_id,
            user_id=user.id,
            role=user.role,
            actor=user.name,
            idempotency_key=payload.idempotency_key,
        )
    except ToolError as exc:
        raise HTTPException(status_code=400, detail={"code": exc.code, "message": exc.message}) from exc
    return {"status": result.status, "data": result.data, "error": result.error, "duration_ms": result.duration_ms}
