"""工具网关核心。

新增工具只需注册 ToolSpec，Agent 通过 list_tools() 动态获取能力，
调用链路上依次经过：Schema 校验 → 权限白名单 → 超时熔断 → 执行 → 审计。
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Callable

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.audit.service import write_audit
from backend.config import settings
from backend.db import models as m


class ToolError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class ToolSpec:
    name: str
    description: str
    input_schema: dict
    required_permission: str = "viewer"
    timeout_ms: int = 5000
    handler: Callable[[dict, dict], dict] | None = field(default=None, repr=False)


@dataclass
class ToolResult:
    status: str  # success / denied / invalid / failed
    data: dict = field(default_factory=dict)
    error: str = ""
    duration_ms: int = 0


def _check_schema(value: dict, schema: dict) -> str | None:
    """轻量 JSON Schema 校验：覆盖 type / required / properties / enum。"""
    if schema.get("type") == "object" and not isinstance(value, dict):
        return "参数必须是对象"
    for key in schema.get("required", []):
        if key not in value:
            return f"缺少必填参数: {key}"
    for key, rule in schema.get("properties", {}).items():
        if key not in value:
            continue
        val = value[key]
        expected = rule.get("type")
        types = {
            "string": str,
            "integer": int,
            "number": (int, float),
            "boolean": bool,
            "array": list,
            "object": dict,
        }
        if expected and expected in types and not isinstance(val, types[expected]):
            return f"参数 {key} 类型错误，期望 {expected}"
        if "enum" in rule and val not in rule["enum"]:
            return f"参数 {key} 不在允许范围内"
    return None


class ToolGateway:
    def __init__(self):
        self._tools: dict[str, ToolSpec] = {}
        self._failures: dict[str, int] = {}
        self._open_until: dict[str, float] = {}

    def register(self, spec: ToolSpec) -> None:
        self._tools[spec.name] = spec

    def list_tools(self) -> list[dict]:
        return [
            {
                "name": s.name,
                "description": s.description,
                "input_schema": s.input_schema,
                "required_permission": s.required_permission,
            }
            for s in self._tools.values()
        ]

    def get(self, name: str) -> ToolSpec:
        if name not in self._tools:
            raise ToolError("not_found", f"工具未注册: {name}")
        return self._tools[name]

    def call(
        self,
        db: Session,
        *,
        name: str,
        params: dict,
        tenant_id: str,
        user_id: str = "",
        role: str = "viewer",
        actor: str = "system",
        idempotency_key: str = "",
    ) -> ToolResult:
        started = time.perf_counter()
        spec = self.get(name)
        result = ToolResult(status="failed")

        # 幂等：同一 idempotency_key 已成功调用则直接返回
        if idempotency_key:
            existing = db.execute(
                select(m.ToolCallLog).where(
                    m.ToolCallLog.tenant_id == tenant_id,
                    m.ToolCallLog.idempotency_key == idempotency_key,
                    m.ToolCallLog.result_status == "success",
                )
            ).scalar_one_or_none()
            if existing:
                return ToolResult(status="success", data={"idempotent_hit": True, "log_id": existing.id})

        # 1) Schema 校验
        error = _check_schema(params, spec.input_schema)
        if error:
            result.status = "invalid"
            result.error = error
            self._finish(db, spec, params, result, tenant_id, user_id, actor, started)
            raise ToolError("invalid_params", error)

        # 2) 权限白名单
        level = {"viewer": 0, "editor": 1, "admin": 2}
        if level.get(role, 0) < level.get(spec.required_permission, 0):
            result.status = "denied"
            result.error = f"需要 {spec.required_permission} 权限"
            self._finish(db, spec, params, result, tenant_id, user_id, actor, started)
            raise ToolError("permission_denied", result.error)

        # 3) 熔断：连续失败达到阈值后短时拒绝
        if self._open_until.get(name, 0) > time.time():
            result.error = "工具熔断中，请稍后重试"
            self._finish(db, spec, params, result, tenant_id, user_id, actor, started)
            raise ToolError("circuit_open", result.error)

        # 4) 执行（超时通过 handler 内部约定；演示工具为本地操作）
        try:
            if spec.handler is None:
                raise ToolError("not_implemented", "工具未绑定 handler")
            data = spec.handler(params, {"tenant_id": tenant_id, "user_id": user_id})
            result.status = "success"
            result.data = data
            self._failures[name] = 0
        except ToolError:
            raise
        except Exception as exc:  # noqa: BLE001 - 统一转成可审计失败
            result.error = str(exc)
            self._failures[name] = self._failures.get(name, 0) + 1
            if self._failures[name] >= settings.circuit_breaker_threshold:
                self._open_until[name] = time.time() + 30
            self._finish(db, spec, params, result, tenant_id, user_id, actor, started)
            raise ToolError("execution_failed", result.error) from exc

        self._finish(db, spec, params, result, tenant_id, user_id, actor, started, idempotency_key)
        return result

    def _finish(self, db, spec, params, result, tenant_id, user_id, actor, started, idempotency_key=""):
        result.duration_ms = int((time.perf_counter() - started) * 1000)
        db.add(
            m.ToolCallLog(
                tenant_id=tenant_id,
                user_id=user_id,
                tool_name=spec.name,
                params=params,
                idempotency_key=idempotency_key,
                result_status=result.status,
                result_summary=str(result.data)[:300],
                error=result.error,
                duration_ms=result.duration_ms,
            )
        )
        write_audit(
            db,
            tenant_id=tenant_id,
            actor=actor,
            action="工具调用",
            target=spec.name,
            detail=f"{result.status} · {result.duration_ms}ms" + (f" · {result.error}" if result.error else ""),
            source="tool",
            after={"status": result.status, "params": params},
        )
        db.flush()


gateway = ToolGateway()
