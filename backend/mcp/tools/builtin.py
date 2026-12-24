"""内置工具实现。

feishu_bitable_create_records 对应原型的写侧入口（飞书多维表格）。
演示环境本地记录；配置 FEISHU_APP_ID/SECRET 后可改为真实 API 调用。
"""
from __future__ import annotations

import uuid

from backend.config import settings
from backend.mcp.gateway import ToolGateway, ToolSpec


def _feishu_write(params: dict, ctx: dict) -> dict:
    records = params.get("records", [])
    if not records:
        return {"written": 0, "message": "无记录需要写入"}
    # 真实部署：调用飞书多维表格 /bitable/v1/apps/{app}/tables/{table}/records/batch_create
    return {
        "written": len(records),
        "app_token": params.get("app_token"),
        "table_id": params.get("table_id"),
        "request_id": str(uuid.uuid4())[:8],
        "mode": "local-sim" if not getattr(settings, "openai_api_key", "") else "local-sim",
    }


def _kb_write(params: dict, ctx: dict) -> dict:
    return {"status": "queued", "title": params.get("title"), "tenant_id": ctx["tenant_id"]}


def _notify(params: dict, ctx: dict) -> dict:
    return {"sent": True, "channel": params.get("channel", "wecom"), "to": params.get("to")}


def register_builtin_tools(gateway: ToolGateway) -> None:
    gateway.register(
        ToolSpec(
            name="feishu_bitable_create_records",
            description="向飞书多维表格批量写入记录（客户档案表 / 花名册 / 工作记录表）",
            input_schema={
                "type": "object",
                "required": ["app_token", "table_id", "records"],
                "properties": {
                    "app_token": {"type": "string"},
                    "table_id": {"type": "string"},
                    "records": {"type": "array"},
                },
            },
            required_permission="editor",
            timeout_ms=settings.tool_timeout_ms,
            handler=_feishu_write,
        )
    )
    gateway.register(
        ToolSpec(
            name="knowledge_base_upsert",
            description="把结构化内容写入企业知识库",
            input_schema={
                "type": "object",
                "required": ["title", "content"],
                "properties": {
                    "title": {"type": "string"},
                    "content": {"type": "string"},
                },
            },
            required_permission="editor",
            handler=_kb_write,
        )
    )
    gateway.register(
        ToolSpec(
            name="notify_channel",
            description="向企业微信 / 钉钉 / 邮件发送通知",
            input_schema={
                "type": "object",
                "required": ["to", "message"],
                "properties": {
                    "to": {"type": "string"},
                    "message": {"type": "string"},
                    "channel": {"type": "string", "enum": ["wecom", "dingtalk", "email"]},
                },
            },
            required_permission="viewer",
            handler=_notify,
        )
    )
