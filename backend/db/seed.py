"""演示种子数据：来自原型里的文档与问答场景，保证启动即可问答。"""
from __future__ import annotations

import hashlib
import json

from sqlalchemy.orm import Session

from backend.auth.security import hash_password
from backend.db import models as m

TENANT_ID = "00000000-0000-0000-0000-000000000001"
KB_ID = "10000000-0000-0000-0000-000000000001"


def _vec(text: str, dim: int = 256) -> list[float]:
    """与 MockEmbedding 同构的确定性向量，保证种子数据可被检索。"""
    from backend.ingestion.embeddings import MockEmbedding

    return MockEmbedding(dim=dim).embed(text)


SEED_DOCS = [
    {
        "title": "员工手册-2026版.pdf",
        "source_url": "seed://员工手册-2026版",
        "section": "制度规范 > 考勤 > 请假",
        "page": 12,
        "content": (
            "请假流程：员工在 OA 系统提交请假申请，写明事由与时间。"
            "3 天以内由直属主管审批，3 天以上需部门负责人审批。"
            "审批通过后自动同步至考勤系统。年假需提前 3 个工作日申请。"
            "病假需提供二级以上医院证明，事后 3 个工作日内补交。"
        ),
    },
    {
        "title": "差旅报销管理制度.docx",
        "source_url": "seed://差旅报销管理制度",
        "section": "制度规范 > 财务 > 差旅报销",
        "page": 5,
        "content": (
            "差旅报销标准：一线城市住宿费不超过 500 元/晚，二线城市不超过 350 元/晚。"
            "市内交通实报实销，需提供票据。超标部分需部门负责人书面说明。"
            "报销单需在出差结束后 15 个工作日内提交，逾期需额外审批。"
        ),
    },
    {
        "title": "入职指引手册.docx",
        "source_url": "seed://入职指引手册",
        "section": "人力资源 > 入职 > 材料清单",
        "page": 3,
        "content": (
            "新员工入职需准备：身份证原件及复印件、学历学位证书、离职证明、"
            "银行卡信息与 1 寸照片。材料齐全后由 HR 录入花名册，"
            "并开通企业邮箱与知识库访问权限。试用期 3 个月，转正需提交工作总结。"
        ),
    },
    {
        "title": "产品功能使用手册.docx",
        "source_url": "seed://产品功能使用手册",
        "section": "产品资料 > 功能 > AI 工作流",
        "page": 8,
        "content": (
            "企业 AI 知识中枢支持知识即问即答、混合检索带引用回答、"
            "MCP 工具网关自动写库、LangGraph 工作流编排与人工审核中断。"
            "客户档案自动更新 Skill 会把线索写入飞书多维表格，"
            "写入前经过 JSON Schema 校验、权限白名单和人工确认三重保险。"
        ),
    },
    {
        "title": "客户常见问题汇总.docx",
        "source_url": "seed://客户常见问题汇总",
        "section": "客户资料 > FAQ > 部署与安全",
        "page": 2,
        "content": (
            "是否支持私有化部署：支持全组件内网部署，Embedding、Rerank 与 LLM 均可本地化。"
            "数据是否隔离：所有查询强制注入 tenant_id，关键表启用 PostgreSQL 行级安全。"
            "按条计费：Skills 按成功调用条数统计，单价可在 200 至 5000 元区间配置。"
        ),
    },
]


SEED_SKILLS = [
    {
        "name": "客户档案自动更新",
        "type": "hitl",
        "description": "从会话与表单抽取客户信息，人工确认后写入飞书多维表格",
        "price_per_call": 5000,
        "trigger_config": {"mode": "manual", "source": ["飞书日历", "会话记录"]},
        "steps": ["抽取字段", "低置信度检测", "人工审核", "写入多维表格"],
    },
    {
        "name": "周报自动汇总",
        "type": "scheduled",
        "description": "每周五 18:00 汇总工作痕迹生成周报文档",
        "price_per_call": 2000,
        "trigger_config": {"cron": "0 18 * * 5"},
        "steps": ["拉取工作痕迹", "结构化整理", "生成周报"],
    },
    {
        "name": "入职材料归档",
        "type": "scheduled",
        "description": "每日 09:00 同步新员工材料到花名册与知识库",
        "price_per_call": 2000,
        "trigger_config": {"cron": "0 9 * * *"},
        "steps": ["读取入职材料", "字段校验", "写入花名册"],
    },
]


def seed_if_empty(db: Session) -> None:
    if db.query(m.Tenant).filter(m.Tenant.id == TENANT_ID).first():
        return

    db.add(m.Tenant(id=TENANT_ID, name="XX公司"))
    db.flush()
    for email, name, role in [
        ("admin@demo.com", "小寒", "admin"),
        ("editor@demo.com", "李娜", "editor"),
        ("viewer@demo.com", "张伟", "viewer"),
    ]:
        db.add(
            m.User(
                tenant_id=TENANT_ID,
                email=email,
                name=name,
                role=role,
                hashed_password=hash_password("demo1234"),
            )
        )

    db.add(
        m.KnowledgeBase(
            id=KB_ID,
            tenant_id=TENANT_ID,
            name="企业知识库·全量文档",
            source_type="local",
            config={"description": "演示用种子知识库"},
        )
    )
    db.flush()

    for item in SEED_DOCS:
        doc = m.Document(
            tenant_id=TENANT_ID,
            kb_id=KB_ID,
            title=item["title"],
            source_url=item["source_url"],
            source_type="seed",
            content_hash=hashlib.sha256(item["content"].encode()).hexdigest(),
            status="active",
        )
        db.add(doc)
        db.flush()
        db.add(
            m.Chunk(
                tenant_id=TENANT_ID,
                kb_id=KB_ID,
                doc_id=doc.id,
                section_path=item["section"],
                content=item["content"],
                embedding=_vec(item["section"] + item["content"]),
                token_count=len(item["content"]) // 2,
                hash=hashlib.sha256(item["content"].encode()).hexdigest(),
                page=item["page"],
                active=True,
            )
        )

    db.add(
        m.Workflow(
            tenant_id=TENANT_ID,
            name="客户档案批量更新",
            dag={
                "nodes": [
                    {"id": "fetch", "type": "source", "label": "拉取会话记录"},
                    {"id": "extract", "type": "llm", "label": "抽取客户字段"},
                    {"id": "review", "type": "approval", "label": "人工审核"},
                    {"id": "write", "type": "tool", "label": "写入多维表格"},
                ],
                "edges": [
                    {"from": "fetch", "to": "extract"},
                    {"from": "extract", "to": "review"},
                    {"from": "review", "to": "write"},
                ],
            },
            cron="0 2 * * *",
            enabled=True,
        )
    )

    for skill in SEED_SKILLS:
        db.add(m.Skill(tenant_id=TENANT_ID, **skill))

    db.add(
        m.Approval(
            tenant_id=TENANT_ID,
            thread_id="demo-thread-1",
            title="客户档案批量更新",
            draft="客户A｜官网表单｜企业版报价｜张伟\n客户B｜线下展会｜私有化部署咨询｜李娜",
            risk_note="检测到 1 处低置信度字段（客户C 电话），建议核实后写入。",
            tool_name="feishu_bitable_create_records",
            tool_params={"app_token": "demo", "table_id": "customers", "records": []},
            status="pending",
        )
    )

    for source, action, target, detail in [
        ("perm", "角色变更", "李娜", "viewer → editor"),
        ("review", "批准草稿", "客户档案批量更新", "批准 AI 草稿并写入飞书多维表格"),
        ("flow", "工作流试运行", "客户档案批量更新", "4 个节点执行完成"),
        ("doc", "发布新版本", "产品功能使用手册.docx", "v2.1 → v2.2"),
        ("tool", "工具调用", "feishu_bitable_create_records", "写入 2 条记录，成功"),
    ]:
        db.add(
            m.AuditLog(
                tenant_id=TENANT_ID,
                actor="小寒",
                action=action,
                target=target,
                detail=detail,
                source=source,
                before={"version": "v2.1"} if source == "doc" else None,
                after={"version": "v2.2"} if source == "doc" else None,
            )
        )

    db.commit()
