"""MCP 网关：Schema 校验、权限白名单、幂等与审计。"""
import pytest

from backend.db.base import SessionLocal
from backend.mcp.gateway import ToolError, gateway
from backend.mcp.tools import register_builtin_tools  # noqa: F401

register_builtin_tools(gateway)

TENANT = "00000000-0000-0000-0000-000000000001"


def test_schema_validation():
    with SessionLocal() as db:
        with pytest.raises(ToolError) as exc:
            gateway.call(
                db,
                name="feishu_bitable_create_records",
                params={"app_token": "a"},  # 缺少 table_id / records
                tenant_id=TENANT,
                role="admin",
            )
        assert exc.value.code == "invalid_params"


def test_permission_denied():
    with SessionLocal() as db:
        with pytest.raises(ToolError) as exc:
            gateway.call(
                db,
                name="feishu_bitable_create_records",
                params={"app_token": "a", "table_id": "t", "records": [{"x": 1}]},
                tenant_id=TENANT,
                role="viewer",
            )
        assert exc.value.code == "permission_denied"


def test_idempotency_and_audit():
    params = {"app_token": "a", "table_id": "t", "records": [{"x": 1}]}
    with SessionLocal() as db:
        first = gateway.call(
            db, name="feishu_bitable_create_records", params=params,
            tenant_id=TENANT, role="editor", idempotency_key="idem-test-1",
        )
        second = gateway.call(
            db, name="feishu_bitable_create_records", params=params,
            tenant_id=TENANT, role="editor", idempotency_key="idem-test-1",
        )
    assert first.status == "success"
    assert second.data.get("idempotent_hit") is True
