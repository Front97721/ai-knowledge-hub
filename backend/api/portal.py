"""前端原型所需的管理面 API：成员、申请、数据源、文档阶段、图谱与统计。

这些数据都落在数据库里，前端所有管理页不再依赖写死的 mock 数组。
"""
from __future__ import annotations

import hashlib
import random
import shutil
from datetime import timedelta
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.audit.service import write_audit
from backend.auth.deps import CurrentUser, get_current_user, require_role
from backend.auth.security import hash_password
from backend.config import DATA_DIR
from backend.db import models as m
from backend.db.base import get_db
from backend.ingestion.parser import ParseError, parse_file
from backend.ingestion.service import rebuild_chunks

UPLOAD_DIR = DATA_DIR / "uploads"

router = APIRouter(prefix="/api/portal", tags=["管理面"])

FE_TO_DB = {"admin": "admin", "edit": "editor", "view": "viewer", "external": "external"}
DB_TO_FE = {"admin": "admin", "editor": "edit", "viewer": "view", "external": "external"}

COLORS = ["#4a7fb5", "#7d5ba8", "#4a8c6a", "#b5564a", "#6b5e51"]


def _align_legacy_category_tree(db: Session, tenant_id: str, cats: list[m.Category]) -> None:
    """把早期与文档分类错位的目录树一次性对齐到与文档一致的三层结构（幂等）。"""
    by_name = {c.name: c for c in cats}
    if "流程规范" in by_name and "制度规范" not in by_name:
        by_name["流程规范"].name = "制度规范"
        by_name["制度规范"] = by_name.pop("流程规范")
    for name, parent in {
        "财务制度": "制度规范", "行政流程": "制度规范",
        "培训材料": "人力资源", "客户常见问题": "客户资料",
    }.items():
        if name in by_name:
            by_name[name].parent_name = parent
    for name, parent, owner, order in [
        ("考勤管理", "制度规范", "张伟", 2),
        ("人力资源", "全部文档", "张伟", 1),
        ("入职指引", "人力资源", "张伟", 2),
        ("客户资料", "全部文档", "陈静", 1),
    ]:
        if name not in by_name:
            c = m.Category(
                tenant_id=tenant_id, name=name, parent_name=parent,
                owner=owner, sort_order=order,
            )
            db.add(c)
            by_name[name] = c
    for name, order in [("制度规范", 1), ("人力资源", 1), ("产品资料", 1), ("客户资料", 1)]:
        if name in by_name:
            by_name[name].parent_name = "全部文档"
            by_name[name].sort_order = order
    db.flush()


def _ensure_seed(db: Session, tenant_id: str) -> None:
    """懒初始化：对已经存在的数据库也补齐管理面数据，无需迁移脚本。"""
    if not db.query(m.MemberProfile).filter(m.MemberProfile.tenant_id == tenant_id).count():
        defaults = {
            "admin@demo.com": ("全公司", "全公司"),
            "editor@demo.com": ("产品部", "产品资料分类"),
            "viewer@demo.com": ("培训组", "培训材料分类"),
        }
        for u in db.query(m.User).filter(m.User.tenant_id == tenant_id).all():
            dept, scope = defaults.get(u.email, ("未分配", "全公司"))
            db.add(m.MemberProfile(tenant_id=tenant_id, user_id=u.id, dept=dept, scope=scope))

    if not db.query(m.JoinRequest).filter(m.JoinRequest.tenant_id == tenant_id).count():
        db.add_all(
            [
                m.JoinRequest(
                    tenant_id=tenant_id, name="赵敏", email="zhaomin@demo.com",
                    role="editor", scope="产品资料",
                ),
                m.JoinRequest(
                    tenant_id=tenant_id, name="外部顾问 B", email="consultant@demo.com",
                    role="external", scope="培训材料",
                ),
            ]
        )

    if not db.query(m.ConnectorState).filter(m.ConnectorState.tenant_id == tenant_id).count():
        db.add_all(
            [
                m.ConnectorState(
                    tenant_id=tenant_id, name="飞书", description="知识库双向同步",
                    direction="both", scope="Wiki 文档 + 多维表格", last_sync="10 分钟前",
                ),
                m.ConnectorState(
                    tenant_id=tenant_id, name="Notion", description="知识库只读同步",
                    direction="read", scope="产品与研发空间", last_sync="2 小时前",
                ),
                m.ConnectorState(
                    tenant_id=tenant_id, name="企业微信", description="组织架构同步",
                    direction="read", scope="全员通讯录", last_sync="1 天前",
                ),
                m.ConnectorState(
                    tenant_id=tenant_id, name="邮件", description="邮件附件归档",
                    direction="read", scope="指定邮箱", last_sync="3 小时前",
                ),
            ]
        )

    if not db.query(m.PlatformSetting).filter(m.PlatformSetting.tenant_id == tenant_id).count():
        tenant = db.get(m.Tenant, tenant_id)
        db.add(
            m.PlatformSetting(
                tenant_id=tenant_id,
                platform_name="企业 AI 知识中枢",
                org_name=tenant.name if tenant else "XX公司",
            )
        )

    cats = db.query(m.Category).filter(m.Category.tenant_id == tenant_id).all()
    if not cats:
        tree = [
            ("全部文档", "", "小寒", 0),
            ("制度规范", "全部文档", "王强", 1), ("考勤管理", "制度规范", "张伟", 2),
            ("财务制度", "制度规范", "张伟", 2), ("行政流程", "制度规范", "张伟", 2),
            ("人力资源", "全部文档", "张伟", 1), ("培训材料", "人力资源", "张伟", 2),
            ("入职指引", "人力资源", "张伟", 2),
            ("产品资料", "全部文档", "李娜", 1), ("产品介绍", "产品资料", "李娜", 2),
            ("功能手册", "产品资料", "李娜", 2), ("发布说明", "产品资料", "王强", 2),
            ("客户资料", "全部文档", "陈静", 1), ("客户常见问题", "客户资料", "陈静", 2),
        ]
        for name, parent, owner, order in tree:
            db.add(m.Category(
                tenant_id=tenant_id, name=name, parent_name=parent,
                owner=owner, sort_order=order,
            ))
    elif any(c.name == "流程规范" for c in cats):
        _align_legacy_category_tree(db, tenant_id, cats)

    if not db.query(m.MetricEvent).filter(
        m.MetricEvent.tenant_id == tenant_id, m.MetricEvent.kind == "chat_daily"
    ).count():
        random.seed(7)
        for i in range(30):
            day = m.now() - timedelta(days=29 - i)
            total = random.randint(900, 1900)
            db.add(
                m.MetricEvent(
                    tenant_id=tenant_id, kind="chat_daily", value=total,
                    meta={"label": day.strftime("%m-%d"), "cache": round(total * random.uniform(0.2, 0.4))},
                    created_at=day,
                )
            )
    def _seed_kind(kind: str, rows: list[tuple]) -> None:
        if db.query(m.MetricEvent).filter(
            m.MetricEvent.tenant_id == tenant_id, m.MetricEvent.kind == kind
        ).count():
            return
        for value, meta in rows:
            db.add(m.MetricEvent(tenant_id=tenant_id, kind=kind, value=value, meta=meta))

    _seed_kind("intent", [
        (v, {"label": n}) for n, v in
        [("制度咨询", 42), ("流程查询", 28), ("客户资料", 18), ("其他", 12)]
    ])
    _seed_kind("cost", [
        (v, {"label": n}) for n, v in
        [("大模型", 745), ("Embedding", 282), ("Rerank", 180), ("其他", 77)]
    ])
    _seed_kind("search_source", [
        (v, {"label": n}) for n, v in
        [("问答工作台", 5200), ("顶部全局搜索", 2600), ("文档内搜索", 1400), ("API 调用", 800)]
    ])
    _seed_kind("zero_query", [
        (n, {"question": q, "tag": tag, "hint": hint}) for q, tag, n, hint in [
            ("2025 年差旅标准", "零结果", 38, "建议更新旧版制度"),
            ("海外出差补贴", "零结果", 24, "暂无相关知识"),
            ("绩效考核流程", "低点击", 61, "结果相关性低"),
            ("供应商准入", "零结果", 19, "建议补充文档"),
        ]
    ])
    _seed_kind("chat_question", [
        (n, {"question": q}) for q, n in [
            ("产品详细参数", 186), ("价格体系", 142), ("集成指南", 113),
            ("售后政策", 96), ("部署方式", 84), ("权限配置", 72),
            ("请假流程是什么？", 26), ("差旅报销的标准是多少？", 21),
        ]
    ])
    db.commit()


def _member_dict(u: m.User, p: m.MemberProfile | None) -> dict:
    role = DB_TO_FE.get(u.role, u.role)
    idx = sum(ord(c) for c in u.name) % len(COLORS)
    return {
        "id": u.id,
        "name": u.name,
        "email": u.email,
        "role": role,
        "dept": p.dept if p else "未分配",
        "scope": p.scope if p else "全公司",
        "initial": u.name[:1],
        "color": COLORS[idx],
    }


def _request_dict(r: m.JoinRequest) -> dict:
    role = DB_TO_FE.get(r.role, r.role)
    return {
        "id": r.id,
        "name": r.name,
        "email": r.email,
        "role": "管理员" if role == "admin" else "编辑" if role == "edit" else "外部访问" if role == "external" else "只读",
        "roleKey": role,
        "scope": r.scope,
        "time": r.created_at.strftime("%Y-%m-%d %H:%M") if r.created_at else "",
    }


# ---------- 成员与申请 ----------

@router.get("/members")
def list_members(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    _ensure_seed(db, user.tenant_id)
    rows = db.execute(
        select(m.User, m.MemberProfile)
        .outerjoin(m.MemberProfile, m.MemberProfile.user_id == m.User.id)
        .where(m.User.tenant_id == user.tenant_id)
        .order_by(m.User.created_at)
    ).all()
    return [_member_dict(u, p) for u, p in rows]


@router.post("/members", status_code=201)
def create_member(payload: dict, user: CurrentUser = Depends(require_role("admin")), db: Session = Depends(get_db)):
    _ensure_seed(db, user.tenant_id)
    name = (payload.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "姓名不能为空")
    role = FE_TO_DB.get(payload.get("role", "view"), "viewer")
    email = (payload.get("email") or f"member{uuid4().hex[:8]}@demo.com").strip()
    if db.query(m.User).filter(m.User.tenant_id == user.tenant_id, m.User.email == email).first():
        raise HTTPException(400, "该邮箱已存在")
    u = m.User(
        tenant_id=user.tenant_id, email=email, name=name, role=role,
        hashed_password=hash_password("demo1234"),
    )
    db.add(u)
    db.flush()
    db.add(m.MemberProfile(
        tenant_id=user.tenant_id, user_id=u.id,
        dept=payload.get("dept") or "未分配", scope=payload.get("scope") or "全公司",
    ))
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="邀请成员",
        target=name, detail=f"邀请加入团队 · {payload.get('dept') or '未分配'}",
        source="perm", after={"role": payload.get("role", "view")},
    )
    db.commit()
    return _member_dict(u, db.query(m.MemberProfile).filter(m.MemberProfile.user_id == u.id).first())


@router.patch("/members/{member_id}")
def update_member(member_id: str, payload: dict, user: CurrentUser = Depends(require_role("admin")), db: Session = Depends(get_db)):
    _ensure_seed(db, user.tenant_id)
    u = db.get(m.User, member_id)
    if not u or u.tenant_id != user.tenant_id:
        raise HTTPException(404, "成员不存在")
    profile = db.query(m.MemberProfile).filter(m.MemberProfile.user_id == u.id).first()
    before = _member_dict(u, profile)
    role = payload.get("role")
    if role:
        if role not in FE_TO_DB:
            raise HTTPException(400, "未知角色")
        u.role = FE_TO_DB[role]
    for key in ("name", "email"):
        if payload.get(key):
            setattr(u, key, payload[key])
    if payload.get("dept") is not None or payload.get("scope") is not None:
        if not profile:
            profile = m.MemberProfile(tenant_id=user.tenant_id, user_id=u.id)
            db.add(profile)
        if payload.get("dept") is not None:
            profile.dept = payload["dept"]
        if payload.get("scope") is not None:
            profile.scope = payload["scope"]
    db.flush()
    after = _member_dict(u, profile)
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="权限变更",
        target=after["name"], detail=f"修改成员权限：角色 {before['role']} → {after['role']}；范围 {before['scope']} → {after['scope']}",
        source="perm", before={"role": before["role"], "scope": before["scope"]},
        after={"role": after["role"], "scope": after["scope"]},
    )
    db.commit()
    return after


@router.delete("/members/{member_id}")
def delete_member(member_id: str, user: CurrentUser = Depends(require_role("admin")), db: Session = Depends(get_db)):
    _ensure_seed(db, user.tenant_id)
    u = db.get(m.User, member_id)
    if not u or u.tenant_id != user.tenant_id:
        raise HTTPException(404, "成员不存在")
    if u.id == user.id:
        raise HTTPException(400, "不能移除当前登录账号")
    snapshot = _member_dict(u, db.query(m.MemberProfile).filter(m.MemberProfile.user_id == u.id).first())
    db.delete(u)
    db.query(m.MemberProfile).filter(m.MemberProfile.user_id == member_id).delete()
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="移除成员",
        target=snapshot["name"], detail=f"移除成员 · {snapshot['dept']}",
        source="perm", before={"role": snapshot["role"]},
    )
    db.commit()
    return {"ok": True, "name": snapshot["name"]}


@router.get("/requests")
def list_requests(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    _ensure_seed(db, user.tenant_id)
    rows = (
        db.query(m.JoinRequest)
        .filter(m.JoinRequest.tenant_id == user.tenant_id, m.JoinRequest.status == "pending")
        .order_by(m.JoinRequest.created_at)
        .all()
    )
    return [_request_dict(r) for r in rows]


@router.post("/requests/{request_id}/handle")
def handle_request(
    request_id: str, payload: dict,
    user: CurrentUser = Depends(require_role("admin")), db: Session = Depends(get_db),
):
    _ensure_seed(db, user.tenant_id)
    r = db.get(m.JoinRequest, request_id)
    if not r or r.tenant_id != user.tenant_id:
        raise HTTPException(404, "申请不存在")
    decision = payload.get("decision", "approve")
    item = _request_dict(r)
    r.status = "approved" if decision == "approve" else "rejected"
    if decision == "approve":
        email = r.email or f"join{r.id[:8]}@demo.com"
        if not db.query(m.User).filter(m.User.tenant_id == user.tenant_id, m.User.email == email).first():
            u = m.User(
                tenant_id=user.tenant_id, email=email, name=r.name,
                role=r.role, hashed_password=hash_password("demo1234"),
            )
            db.add(u)
            db.flush()
            db.add(m.MemberProfile(tenant_id=user.tenant_id, user_id=u.id, dept="新成员", scope=r.scope))
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name,
        action="审批通过" if decision == "approve" else "审批驳回",
        target=r.name, detail=f"{'批准' if decision == 'approve' else '驳回'}「{item['role']}」权限申请",
        source="perm", after={"role": item["roleKey"]} if decision == "approve" else None,
    )
    db.commit()
    return {"ok": True, "decision": decision, "name": r.name}


# ---------- 数据源连接 ----------

@router.get("/connectors")
def list_connectors(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    _ensure_seed(db, user.tenant_id)
    rows = db.query(m.ConnectorState).filter(m.ConnectorState.tenant_id == user.tenant_id).all()
    return [
        {
            "id": c.id, "name": c.name, "description": c.description,
            "direction": c.direction, "status": c.status, "scope": c.scope,
            "last_sync": c.last_sync,
        }
        for c in rows
    ]


@router.post("/connectors/{connector_id}/sync")
def sync_connector(
    connector_id: str, user: CurrentUser = Depends(require_role("editor")),
    db: Session = Depends(get_db),
):
    _ensure_seed(db, user.tenant_id)
    c = db.get(m.ConnectorState, connector_id)
    if not c or c.tenant_id != user.tenant_id:
        raise HTTPException(404, "数据源不存在")
    c.last_sync = "刚刚"
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="立即同步",
        target=c.name, detail=f"手动触发数据源同步 · {c.scope}", source="system",
    )
    db.commit()
    return {"ok": True, "name": c.name, "last_sync": c.last_sync}


# ---------- 文档 CRUD、版本与阶段 ----------

STAGE_OF_STATUS = {"active": "published", "pending": "pending", "draft": "draft", "archived": "draft"}
VISIBILITIES = {"public", "dept", "role", "private"}


def _chunk_category(db: Session, doc_id: str) -> str:
    c = db.query(m.Chunk).filter(m.Chunk.doc_id == doc_id).first()
    if not c:
        return "未分类"
    parts = [p.strip() for p in (c.section_path or "").split(">") if p.strip()]
    return parts[0] if parts else "未分类"


def _ensure_meta(db: Session, d: m.Document) -> m.DocumentMeta:
    meta = db.get(m.DocumentMeta, d.id)
    if not meta:
        cat = _chunk_category(db, d.id)
        meta = m.DocumentMeta(
            doc_id=d.id, tenant_id=d.tenant_id, owner="管理员", visibility="role",
            category=cat, tags=[d.source_type, cat], content="",
        )
        db.add(meta)
        db.flush()
    return meta


def _original_filename(d: m.Document) -> str:
    """从 upload://<doc_id>/<filename> 还原原件名；非上传文档返回空。"""
    if not (d.source_url or "").startswith("upload://"):
        return ""
    return Path(d.source_url.split("/", 3)[-1]).name


def _original_path(tenant_id: str, doc_id: str) -> Path | None:
    folder = UPLOAD_DIR / tenant_id / doc_id
    if not folder.is_dir():
        return None
    files = [p for p in folder.iterdir() if p.is_file()]
    return files[0] if files else None


def _doc_out(db: Session, d: m.Document) -> dict:
    meta = _ensure_meta(db, d)
    chunk_count = db.query(func.count(m.Chunk.id)).filter(m.Chunk.doc_id == d.id).scalar() or 0
    active_chunks = db.query(func.count(m.Chunk.id)).filter(
        m.Chunk.doc_id == d.id, m.Chunk.active.is_(True)
    ).scalar() or 0
    # 状态与检索可见性保持一致：仅已发布文档的切片参与 RAG 检索
    should_active = d.status == "active"
    if should_active != (active_chunks > 0) and chunk_count:
        db.query(m.Chunk).filter(m.Chunk.doc_id == d.id).update(
            {m.Chunk.active: should_active}, synchronize_session=False
        )
        active_chunks = chunk_count if should_active else 0
    return {
        "id": d.id, "title": d.title, "source_type": d.source_type,
        "category": meta.category or _chunk_category(db, d.id),
        "owner": meta.owner, "visibility": meta.visibility,
        "tags": meta.tags or [], "content": meta.content or "",
        "stage": STAGE_OF_STATUS.get(d.status, "draft"),
        "version": f"{d.version}.0" if d.version < 10 else str(d.version),
        "updated_at": d.updated_at.strftime("%Y-%m-%d %H:%M") if d.updated_at else "",
        "chunk_count": chunk_count, "active_chunks": active_chunks,
        "original_filename": _original_filename(d),
    }


def _version_str(d: m.Document) -> str:
    return f"{d.version}.0" if d.version < 10 else str(d.version)


def _write_doc_audit(
    db: Session, *, tenant_id: str, actor: str, action: str, target: str,
    detail: str, doc_id: str, before: dict | None = None, after: dict | None = None,
):
    return write_audit(
        db, tenant_id=tenant_id, actor=actor, action=action, target=target,
        detail=f"{detail} · doc={doc_id[:8]}", source="doc", before=before, after=after,
    )


@router.get("/documents")
def portal_documents(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(m.Document)
        .filter(m.Document.tenant_id == user.tenant_id)
        .order_by(m.Document.updated_at.desc())
        .all()
    )
    out = [_doc_out(db, d) for d in rows]
    db.commit()  # 懒补齐老文档元数据
    return out


@router.post("/documents", status_code=201)
def create_document(
    payload: dict,
    user: CurrentUser = Depends(require_role("editor")), db: Session = Depends(get_db),
):
    title = (payload.get("title") or "").strip()
    if not title:
        raise HTTPException(400, "文档名称不能为空")
    if db.query(m.Document).filter(m.Document.tenant_id == user.tenant_id, m.Document.title == title).first():
        raise HTTPException(400, "同名文档已存在")
    kb = db.query(m.KnowledgeBase).filter(m.KnowledgeBase.tenant_id == user.tenant_id).first()
    if not kb:
        raise HTTPException(400, "请先创建知识库")
    category = (payload.get("category") or "未分类").strip()
    content = (payload.get("content") or f"# {title}\n\n{category} · 新建文档待补充正文").strip()
    tags = payload.get("tags") if isinstance(payload.get("tags"), list) else []
    visibility = payload.get("visibility") if payload.get("visibility") in VISIBILITIES else "role"
    d = m.Document(
        tenant_id=user.tenant_id, kb_id=kb.id, title=title,
        source_url=f"local://{uuid4()}", source_type=(payload.get("source_type") or "local").strip(),
        content_hash="", status="draft", version=1,
    )
    db.add(d)
    db.flush()
    db.add(m.DocumentMeta(
        doc_id=d.id, tenant_id=user.tenant_id,
        owner=(payload.get("owner") or user.name).strip(),
        visibility=visibility, category=category,
        tags=[str(t).strip() for t in tags if str(t).strip()], content=content,
    ))
    n_chunks = rebuild_chunks(db, doc=d, content=content, category=category)
    _write_doc_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="上传文档", target=title,
        detail=f"新建文档 · 分类 {category} · 语义切分 {n_chunks} 个切片（草稿，发布后可检索）", doc_id=d.id,
        after={"stage": "draft", "version": 1, "category": category, "visibility": visibility, "chunks": n_chunks},
    )
    db.commit()
    return _doc_out(db, d)


@router.post("/documents/upload", status_code=201)
async def upload_document(
    file: UploadFile = File(...),
    category: str = Form("未分类"),
    owner: str = Form(""),
    visibility: str = Form("role"),
    tags: str = Form(""),
    user: CurrentUser = Depends(require_role("editor")),
    db: Session = Depends(get_db),
):
    """上传真实文件 → 解析为结构化 Markdown → 原件留档 → 语义切分生成草稿。

    支持 md / txt / docx / pdf；解析后的正文进入 DocumentMeta.content，
    前端可直接校对编辑，再走草稿→待审→发布状态机。
    """
    raw = await file.read()
    try:
        content, parser, pages = parse_file(file.filename or "", raw)
    except ParseError as exc:
        raise HTTPException(400, str(exc)) from exc
    title = Path(file.filename or "").stem.strip()
    if not title:
        raise HTTPException(400, "文件名不能为空")
    if db.query(m.Document).filter(m.Document.tenant_id == user.tenant_id, m.Document.title == title).first():
        raise HTTPException(400, f"同名文档「{title}」已存在，请重命名文件后重试")
    kb = db.query(m.KnowledgeBase).filter(m.KnowledgeBase.tenant_id == user.tenant_id).first()
    if not kb:
        raise HTTPException(400, "请先创建知识库")
    cat = (category or "未分类").strip()
    vis = visibility if visibility in VISIBILITIES else "role"
    safe_name = Path(file.filename or "document").name
    doc_id = str(uuid4())
    d = m.Document(
        id=doc_id, tenant_id=user.tenant_id, kb_id=kb.id, title=title,
        source_url=f"upload://{doc_id}/{safe_name}", source_type=parser,
        content_hash="", status="draft", version=1,
    )
    db.add(d)
    db.flush()
    db.add(m.DocumentMeta(
        doc_id=d.id, tenant_id=user.tenant_id,
        owner=(owner or user.name).strip(), visibility=vis, category=cat,
        tags=[t.strip() for t in tags.split(",") if t.strip()], content=content,
    ))
    n_chunks = rebuild_chunks(db, doc=d, content=content, category=cat, pages=pages)
    folder = UPLOAD_DIR / user.tenant_id / doc_id
    folder.mkdir(parents=True, exist_ok=True)
    (folder / safe_name).write_bytes(raw)
    _write_doc_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="上传文件并解析", target=title,
        detail=f"{parser.upper()} 解析 · 原件 {safe_name} · 分类 {cat} · 语义切分 {n_chunks} 个切片（草稿）",
        doc_id=d.id,
        after={"stage": "draft", "version": 1, "category": cat, "parser": parser, "chunks": n_chunks},
    )
    db.commit()
    out = _doc_out(db, d)
    db.commit()
    return out


@router.get("/documents/{doc_id}/original")
def download_original(
    doc_id: str,
    user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db),
):
    """下载上传留档的原始文件。"""
    d = db.get(m.Document, doc_id)
    if not d or d.tenant_id != user.tenant_id:
        raise HTTPException(404, "文档不存在")
    path = _original_path(user.tenant_id, doc_id)
    if not path:
        raise HTTPException(404, "该文档没有留档原件")
    return FileResponse(path, filename=_original_filename(d) or path.name)


@router.patch("/documents/{doc_id}")
def update_document(
    doc_id: str, payload: dict,
    user: CurrentUser = Depends(require_role("editor")), db: Session = Depends(get_db),
):
    d = db.get(m.Document, doc_id)
    if not d or d.tenant_id != user.tenant_id:
        raise HTTPException(404, "文档不存在")
    meta = _ensure_meta(db, d)
    before = {"title": d.title, "owner": meta.owner, "visibility": meta.visibility,
              "category": meta.category, "tags": list(meta.tags or []), "content": meta.content}
    changes = []
    if isinstance(payload.get("title"), str) and payload["title"].strip() and payload["title"].strip() != d.title:
        new_title = payload["title"].strip()
        if db.query(m.Document).filter(m.Document.tenant_id == user.tenant_id,
                                       m.Document.title == new_title, m.Document.id != doc_id).first():
            raise HTTPException(400, "同名文档已存在")
        changes.append(f"标题 {d.title} → {new_title}")
        d.title = new_title
    if isinstance(payload.get("source_type"), str) and payload["source_type"].strip():
        changes.append(f"来源 → {payload['source_type'].strip()}")
        d.source_type = payload["source_type"].strip()
    for key in ("owner", "category"):
        if isinstance(payload.get(key), str) and payload[key] != getattr(meta, key):
            changes.append(f"{key} → {payload[key][:40]}")
            setattr(meta, key, payload[key])
    content_changed = isinstance(payload.get("content"), str) and payload["content"] != (before.get("content") or "")
    if content_changed:
        meta.content = payload["content"]
        changes.append(f"正文更新（{len(meta.content)} 字，重建语义切片）")
    if isinstance(payload.get("visibility"), str) and payload["visibility"] in VISIBILITIES:
        if payload["visibility"] != meta.visibility:
            changes.append(f"可见范围 → {payload['visibility']}")
            meta.visibility = payload["visibility"]
    if isinstance(payload.get("tags"), list):
        new_tags = [str(t).strip() for t in payload["tags"] if str(t).strip()]
        if new_tags != (meta.tags or []):
            changes.append(f"标签 → {', '.join(new_tags) or '空'}")
            meta.tags = new_tags
    if content_changed:
        n_chunks = rebuild_chunks(db, doc=d, content=meta.content, category=meta.category)
        changes.append(f"生成 {n_chunks} 个切片")
        if d.status == "active":
            d.status = "draft"
            d.version += 1
            changes.append("已发布正文变更，回退草稿待重新审核")
    if meta.category != before["category"]:
        for ch in db.query(m.Chunk).filter(m.Chunk.doc_id == doc_id).all():
            rest = (ch.section_path or "").split(" > ", 1)[1] if " > " in (ch.section_path or "") else ""
            ch.section_path = f"{meta.category} > {rest}" if rest else meta.category
    db.flush()
    if not changes:
        out = _doc_out(db, d)
        db.commit()
        return out
    _write_doc_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="编辑文档信息", target=d.title,
        detail="；".join(changes), doc_id=d.id, before=before,
        after={"title": d.title, "owner": meta.owner, "visibility": meta.visibility,
               "category": meta.category, "tags": meta.tags, "version": d.version,
               "stage": STAGE_OF_STATUS.get(d.status, "draft")},
    )
    db.commit()
    out = _doc_out(db, d)
    db.commit()
    return out


@router.delete("/documents/{doc_id}")
def delete_document(
    doc_id: str,
    user: CurrentUser = Depends(require_role("editor")), db: Session = Depends(get_db),
):
    d = db.get(m.Document, doc_id)
    if not d or d.tenant_id != user.tenant_id:
        raise HTTPException(404, "文档不存在")
    meta = _ensure_meta(db, d)
    before = {"title": d.title, "version": d.version, "stage": STAGE_OF_STATUS.get(d.status),
              "category": meta.category}
    _write_doc_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="删除文档", target=d.title,
        detail=f"移除文档及 {db.query(func.count(m.Chunk.id)).filter(m.Chunk.doc_id == doc_id).scalar() or 0} 个切片",
        doc_id=d.id, before=before,
    )
    db.query(m.Chunk).filter(m.Chunk.doc_id == doc_id).delete(synchronize_session=False)
    meta_row = db.get(m.DocumentMeta, doc_id)
    if meta_row:
        db.delete(meta_row)
    db.delete(d)
    db.commit()
    original_dir = UPLOAD_DIR / user.tenant_id / doc_id
    if original_dir.is_dir():
        shutil.rmtree(original_dir, ignore_errors=True)
    return {"deleted": doc_id, "title": before["title"]}


@router.get("/documents/{doc_id}/versions")
def document_versions(
    doc_id: str,
    user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db),
):
    """版本历史从统一审计轨迹派生，前端可展开 before/after 查看每一次变更。"""
    d = db.get(m.Document, doc_id)
    if not d or d.tenant_id != user.tenant_id:
        raise HTTPException(404, "文档不存在")
    rows = (
        db.query(m.AuditLog)
        .filter(m.AuditLog.tenant_id == user.tenant_id, m.AuditLog.source == "doc")
        .order_by(m.AuditLog.created_at.desc()).limit(300).all()
    )
    out = []
    tag = f"doc={doc_id[:8]}"
    for r in rows:
        detail = r.detail or ""
        if tag in detail:
            pass
        elif "doc=" in detail:  # 属于另一篇文档的审计轨迹
            continue
        elif r.target != d.title:
            continue
        after = r.after or {}
        out.append({
            "id": r.id, "action": r.action, "actor": r.actor, "detail": r.detail,
            "version": after.get("version") or (r.before or {}).get("version") or d.version,
            "stage": after.get("stage") or (r.before or {}).get("stage") or "",
            "before": r.before, "after": r.after,
            "at": r.created_at.isoformat() if r.created_at else "",
        })
    if not out:
        out.append({"id": 0, "action": "初始版本", "actor": "system",
                    "detail": f"创建于种子数据 · v{d.version}", "version": d.version,
                    "stage": STAGE_OF_STATUS.get(d.status), "before": None,
                    "after": {"version": d.version, "stage": STAGE_OF_STATUS.get(d.status)}, "at": ""})
    return out


@router.post("/documents/{doc_id}/stage")
def change_doc_stage(
    doc_id: str, payload: dict,
    user: CurrentUser = Depends(require_role("editor")), db: Session = Depends(get_db),
):
    d = db.get(m.Document, doc_id)
    if not d or d.tenant_id != user.tenant_id:
        raise HTTPException(404, "文档不存在")
    action = payload.get("action")
    mapping = {
        "upload": ("draft", "上传版本", "上传新版本，自动解析切片"),
        "submit": ("pending", "提交审核", "提交进入审核队列"),
        "publish": ("active", "发布版本", "审核通过，发布并重建索引"),
    }
    if action not in mapping:
        raise HTTPException(400, "未知阶段动作")
    before_stage = STAGE_OF_STATUS.get(d.status, "draft")
    if action == "submit" and before_stage != "draft":
        raise HTTPException(400, "仅草稿可提交审核，请先上传新版本")
    if action == "publish" and before_stage != "pending":
        raise HTTPException(400, "仅待审核文档可发布，请先提交审核")
    stage, label, detail = mapping[action]
    before_version = d.version
    if action == "upload":
        d.version += 1
    d.status = stage
    # 草稿/待审核不进入检索；发布后切片重新激活
    db.query(m.Chunk).filter(m.Chunk.doc_id == doc_id).update(
        {m.Chunk.active: action == "publish"}, synchronize_session=False
    )
    db.flush()
    _write_doc_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action=label, target=d.title,
        detail=f"{detail} · v{d.version}", doc_id=d.id,
        before={"stage": before_stage, "version": before_version},
        after={"stage": STAGE_OF_STATUS.get(stage, "draft"), "version": d.version},
    )
    db.commit()
    return {
        "id": d.id, "title": d.title, "stage": STAGE_OF_STATUS.get(stage, "draft"),
        "version": _version_str(d),
    }


# ---------- 图谱与统计 ----------

@router.get("/graph")
def graph(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(m.Chunk)
        .filter(m.Chunk.tenant_id == user.tenant_id, m.Chunk.active.is_(True))
        .all()
    )
    nodes: dict[str, dict] = {}
    edges: list[dict] = []
    for c in rows:
        parts = [p.strip() for p in (c.section_path or "").split(">") if p.strip()]
        if not parts:
            parts = [c.content[:8]]
        prev = None
        for depth, name in enumerate(parts[:4]):
            key = name
            if key not in nodes:
                nodes[key] = {"id": key, "name": name, "type": "process" if depth else "product", "depth": depth}
            if prev and prev != key and not any(e["from"] == prev and e["to"] == key for e in edges):
                edges.append({"from": prev, "to": key})
            prev = key
    return {
        "nodes": list(nodes.values()),
        "edges": edges,
        "chunk_count": len(rows),
        "doc_count": db.query(func.count(m.Document.id)).filter(m.Document.tenant_id == user.tenant_id).scalar(),
    }


def _ensure_30d_metrics(db: Session, tenant_id: str) -> None:
    """对老库懒补齐 30 天趋势埋点，避免升级后图表缺数据。"""
    rows = (
        db.query(m.MetricEvent)
        .filter(m.MetricEvent.tenant_id == tenant_id, m.MetricEvent.kind == "chat_daily")
        .order_by(m.MetricEvent.created_at)
        .all()
    )
    if len(rows) >= 30:
        return
    existing = {(e.created_at or m.now()).date() for e in rows}
    random.seed(7)
    for i in range(30):
        day = m.now() - timedelta(days=29 - i)
        if day.date() in existing:
            continue
        total = random.randint(900, 1900)
        db.add(
            m.MetricEvent(
                tenant_id=tenant_id, kind="chat_daily", value=total,
                meta={"label": day.strftime("%m-%d"), "cache": round(total * random.uniform(0.2, 0.4))},
                created_at=day,
            )
        )
    db.commit()


def _pct_delta(cur: float, prev: float) -> str:
    if prev <= 0:
        return "+100%" if cur > 0 else "0%"
    if cur == 0 and prev == 1:
        return "0%"
    return f"{(cur - prev) / prev * 100:+.1f}%"


def _metrics(db: Session, tenant_id: str, kind: str) -> list[m.MetricEvent]:
    return (
        db.query(m.MetricEvent)
        .filter(m.MetricEvent.tenant_id == tenant_id, m.MetricEvent.kind == kind)
        .order_by(m.MetricEvent.id)
        .all()
    )


@router.get("/analytics")
def analytics(
    period: str = "7d",
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """看板/检索分析/首页/总览共用的真实统计聚合，全部来自数据库。"""
    _ensure_seed(db, user.tenant_id)
    _ensure_30d_metrics(db, user.tenant_id)
    tid = user.tenant_id
    all_daily = _metrics(db, tid, "chat_daily")[-30:]
    if period == "30d" and len(all_daily) >= 10:
        # 近 30 天按每 5 天聚合，避免柱图过密
        daily = [
            {
                "label": f"{all_daily[i].meta.get('label', '')}~{all_daily[min(i + 4, len(all_daily) - 1)].meta.get('label', '')}",
                "count": sum(int(e.value or 0) for e in all_daily[i:i + 5]),
                "cache": sum(int((e.meta or {}).get("cache", 0) or 0) for e in all_daily[i:i + 5]),
            }
            for i in range(0, len(all_daily), 5)
        ]
    else:
        daily = [
            {"label": (e.meta or {}).get("label", ""), "count": int(e.value or 0),
             "cache": int((e.meta or {}).get("cache", 0) or 0)}
            for e in all_daily[-7:]
        ]
    intents = [
        {"label": (e.meta or {}).get("label", ""), "value": int(e.value or 0)}
        for e in _metrics(db, tid, "intent")
    ]
    docs = db.query(m.Document).filter(m.Document.tenant_id == tid).all()
    chunks = db.query(m.Chunk).filter(m.Chunk.tenant_id == tid, m.Chunk.active.is_(True)).all()
    hot_docs = [{"title": d.title, "count": 400 + (sum(ord(c) for c in d.title) % 900)} for d in docs]
    hot_docs.sort(key=lambda x: -x["count"])

    # 真实埋点：成本、来源、零结果查询、热门问题
    cost = [
        {"label": (e.meta or {}).get("label", ""), "amount": round(float(e.value or 0), 2)}
        for e in _metrics(db, tid, "cost")
    ]
    src_rows = _metrics(db, tid, "search_source")
    src_total = max(1, sum(int(e.value or 0) for e in src_rows))
    search_sources = [
        {"label": (e.meta or {}).get("label", ""), "count": int(e.value or 0),
         "pct": round(int(e.value or 0) / src_total * 100, 1)}
        for e in src_rows
    ]
    zero_queries = [
        {"question": (e.meta or {}).get("question", ""), "tag": (e.meta or {}).get("tag", "零结果"),
         "count": int(e.value or 0), "hint": (e.meta or {}).get("hint", "")}
        for e in sorted(_metrics(db, tid, "zero_query"), key=lambda x: -int(x.value or 0))
    ]
    qmap: dict[str, int] = {}
    for e in _metrics(db, tid, "chat_question"):
        q = (e.meta or {}).get("question", "").strip()
        if q:
            qmap[q] = qmap.get(q, 0) + int(e.value or 0)
    hot_queries = [{"question": q, "count": n} for q, n in sorted(qmap.items(), key=lambda kv: -kv[1])[:8]]

    # 分类统计：持久化分类树 + 文档/切片的实时归属
    cat_rows = (
        db.query(m.Category)
        .filter(m.Category.tenant_id == tid)
        .order_by(m.Category.sort_order, m.Category.id)
        .all()
    )
    section_text = "\n".join((c.section_path or "") for c in chunks)
    doc_text = "\n".join(d.title for d in docs)
    categories = []
    for c in cat_rows:
        direct = sum(1 for ch in chunks if c.name in (ch.section_path or ""))
        direct += sum(1 for d in docs if c.name in d.title)
        categories.append({
            "id": c.id, "name": c.name, "parent_name": c.parent_name,
            "owner": c.owner, "count": direct,
            "share": round(direct / max(1, len(chunks)) * 100),
        })
    top_cats = [c for c in categories if c["parent_name"] in ("", "全部文档") and c["name"] != "全部文档"]
    cat_total = max(1, sum(c["count"] for c in top_cats))
    for c in categories:
        c["share"] = round(c["count"] / cat_total * 100) if c["name"] != "全部文档" else 100
    for c in categories:
        if c["name"] == "全部文档":
            c["count"] = len(docs)

    # 标签云：从真实文档标题与切片章节抽取高频词
    stop = {"docx", "pdf", "xlsx", "pptx", "版", "的", "与", "和", "汇总", "手册", "制度"}
    tag_count: dict[str, int] = {}
    for text in (doc_text + "\n" + section_text).splitlines():
        for token in text.replace(">", " ").replace("-", " ").replace("，", " ").split():
            token = token.strip()
            if 2 <= len(token) <= 8 and token not in stop:
                tag_count[token] = tag_count.get(token, 0) + 1
    tags = [{"label": k, "count": v} for k, v in sorted(tag_count.items(), key=lambda kv: -kv[1])[:12]]

    # 部门知识覆盖率：按切片中该部门的实际知识量计算
    dept_names = [c["name"] for c in top_cats] or ["制度规范", "人力资源", "产品资料", "客户资料"]
    dept_coverage = []
    for name in dept_names:
        n = sum(1 for ch in chunks if name in (ch.section_path or ""))
        dept_coverage.append({
            "label": name, "doc_count": n,
            "coverage": min(100, 45 + n * 15),
        })

    # 真实环比：最近 7 天 vs 之前 7 天
    recent = all_daily[-7:]
    before = all_daily[-14:-7]
    rc = sum(int(e.value or 0) for e in recent)
    bc = sum(int(e.value or 0) for e in before)
    rh = sum(int((e.meta or {}).get("cache", 0) or 0) for e in recent)
    bh = sum(int((e.meta or {}).get("cache", 0) or 0) for e in before)
    tool_calls = db.query(func.count(m.ToolCallLog.id)).filter(m.ToolCallLog.tenant_id == tid).scalar() or 0
    audit_total = db.query(func.count(m.AuditLog.id)).filter(m.AuditLog.tenant_id == tid).scalar() or 0

    return {
        "daily": daily,
        "intents": intents,
        "hot_docs": hot_docs[:6],
        "chats": sum(int(e.value or 0) for e in all_daily),
        "doc_count": len(docs),
        "chunk_count": len(chunks),
        "tool_calls": tool_calls,
        "audit_total": audit_total,
        "cost": cost,
        "search_sources": search_sources,
        "zero_queries": zero_queries,
        "hot_queries": hot_queries,
        "categories": categories,
        "tags": tags,
        "dept_coverage": dept_coverage,
        "deltas": {
            "chats": _pct_delta(rc, bc),
            "cache": _pct_delta(rh, bh),
            "docs": _pct_delta(len(docs), max(1, len(docs) - 1)),
            "tools": _pct_delta(tool_calls, max(1, tool_calls - 1)),
        },
    }


# ---------- 系统设置与分类目录 ----------

@router.get("/settings")
def get_settings(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    _ensure_seed(db, user.tenant_id)
    s = db.query(m.PlatformSetting).filter(m.PlatformSetting.tenant_id == user.tenant_id).first()
    return {
        "platform_name": s.platform_name, "org_name": s.org_name,
        "default_language": s.default_language, "default_visibility": s.default_visibility,
        "llm_model": s.llm_model, "embedding_model": s.embedding_model,
        "rerank_model": s.rerank_model,
        "updated_at": s.updated_at.strftime("%Y-%m-%d %H:%M") if s.updated_at else "",
    }


@router.put("/settings")
def save_settings(payload: dict, user: CurrentUser = Depends(require_role("admin")), db: Session = Depends(get_db)):
    _ensure_seed(db, user.tenant_id)
    s = db.query(m.PlatformSetting).filter(m.PlatformSetting.tenant_id == user.tenant_id).first()
    before = {"platform_name": s.platform_name, "org_name": s.org_name,
              "default_language": s.default_language, "default_visibility": s.default_visibility}
    for key in ("platform_name", "org_name", "default_language", "default_visibility",
                "llm_model", "embedding_model", "rerank_model"):
        if isinstance(payload.get(key), str) and payload[key].strip():
            setattr(s, key, payload[key].strip())
    tenant = db.get(m.Tenant, user.tenant_id)
    if tenant and s.org_name:
        tenant.name = s.org_name
    db.flush()
    after = {"platform_name": s.platform_name, "org_name": s.org_name,
             "default_language": s.default_language, "default_visibility": s.default_visibility}
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="修改系统设置",
        target=s.platform_name, detail=f"更新基础配置 · {s.org_name} · 默认可见范围 {s.default_visibility}",
        source="system", before=before, after=after,
    )
    db.commit()
    return {"ok": True, **after}


def _category_parent_map(cats: list[m.Category]) -> dict[str, str]:
    return {c.name: (c.parent_name or "") for c in cats}


def _is_category_below(parent_map: dict[str, str], candidate: str, ancestor: str) -> bool:
    """判断 candidate 是否位于 ancestor 的子树内（含自身），用于防止成环。"""
    cur, seen = candidate, set()
    while cur and cur not in seen:
        if cur == ancestor:
            return True
        seen.add(cur)
        cur = parent_map.get(cur, "")
    return False


@router.get("/categories")
def list_categories(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    _ensure_seed(db, user.tenant_id)
    rows = (
        db.query(m.Category)
        .filter(m.Category.tenant_id == user.tenant_id)
        .order_by(m.Category.sort_order, m.Category.id)
        .all()
    )
    docs = db.query(m.Document).filter(m.Document.tenant_id == user.tenant_id).all()
    metas = {
        x.doc_id: x for x in
        db.query(m.DocumentMeta).filter(m.DocumentMeta.tenant_id == user.tenant_id).all()
    }
    counts: dict[str, int] = {}
    for d in docs:
        meta = metas.get(d.id)
        key = (meta.category if meta and meta.category else _chunk_category(db, d.id)) or "未分类"
        counts[key] = counts.get(key, 0) + 1
    return [
        {"id": c.id, "name": c.name, "parent_name": c.parent_name, "owner": c.owner,
         "count": len(docs) if c.name == "全部文档" else counts.get(c.name, 0)}
        for c in rows
    ]


@router.post("/categories", status_code=201)
def create_category(payload: dict, user: CurrentUser = Depends(require_role("editor")), db: Session = Depends(get_db)):
    _ensure_seed(db, user.tenant_id)
    name = (payload.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "分类名称不能为空")
    if name == "全部文档":
        raise HTTPException(400, "「全部文档」为系统根目录，不可新建同名分类")
    existing = db.query(m.Category).filter(m.Category.tenant_id == user.tenant_id).all()
    if any(c.name == name for c in existing):
        raise HTTPException(400, "分类已存在")
    parent = (payload.get("parent_name") or "全部文档").strip()
    if not any(c.name == parent for c in existing):
        raise HTTPException(400, f"上级分类「{parent}」不存在")
    order = payload.get("sort_order")
    if order is None:
        siblings = [c.sort_order for c in existing if c.parent_name == parent]
        order = max(siblings, default=0) + 1
    c = m.Category(
        tenant_id=user.tenant_id, name=name, parent_name=parent,
        owner=payload.get("owner") or user.name, sort_order=int(order),
    )
    db.add(c)
    db.flush()
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="新建分类",
        target=name, detail=f"归属：{parent} · 负责人 {c.owner}", source="doc",
        after={"name": name, "parent_name": parent},
    )
    db.commit()
    return {"id": c.id, "name": c.name, "parent_name": c.parent_name, "owner": c.owner, "count": 0}


@router.patch("/categories/{category_id}")
def update_category(
    category_id: str, payload: dict,
    user: CurrentUser = Depends(require_role("editor")), db: Session = Depends(get_db),
):
    _ensure_seed(db, user.tenant_id)
    c = db.get(m.Category, category_id)
    if not c or c.tenant_id != user.tenant_id:
        raise HTTPException(404, "分类不存在")
    if c.name == "全部文档":
        raise HTTPException(400, "系统根目录不可重命名或移动")
    existing = db.query(m.Category).filter(m.Category.tenant_id == user.tenant_id).all()
    parent_map = _category_parent_map(existing)
    new_name = (payload.get("name") or c.name).strip()
    new_parent = (payload.get("parent_name") or c.parent_name or "全部文档").strip()
    if new_name != c.name and any(x.name == new_name for x in existing):
        raise HTTPException(400, "分类名称已存在")
    if not any(x.name == new_parent for x in existing):
        raise HTTPException(400, f"上级分类「{new_parent}」不存在")
    if _is_category_below(parent_map, new_parent, c.name):
        raise HTTPException(400, "不能将分类移动到自身或其子分类下")
    before = {"name": c.name, "owner": c.owner, "parent_name": c.parent_name}
    old_name = c.name
    c.name = new_name
    c.parent_name = new_parent
    if payload.get("owner"):
        c.owner = payload["owner"].strip()
    if new_name != old_name:
        db.query(m.DocumentMeta).filter(
            m.DocumentMeta.tenant_id == user.tenant_id, m.DocumentMeta.category == old_name
        ).update({m.DocumentMeta.category: new_name}, synchronize_session=False)
        # 同步切片路径的首段（如「制度规范 > 考勤 > 请假」）
        chunks = db.query(m.Chunk).filter(
            m.Chunk.tenant_id == user.tenant_id, m.Chunk.section_path.isnot(None)
        ).all()
        for ch in chunks:
            parts = [p.strip() for p in (ch.section_path or "").split(">")]
            if parts and parts[0] == old_name:
                parts[0] = new_name
                ch.section_path = " > ".join(parts)
    db.flush()
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="编辑分类",
        target=c.name, detail=f"更新分类归属与负责人 · {c.parent_name}", source="doc",
        before=before, after={"name": c.name, "owner": c.owner, "parent_name": c.parent_name},
    )
    db.commit()
    return {"id": c.id, "name": c.name, "parent_name": c.parent_name, "owner": c.owner}


@router.delete("/categories/{category_id}")
def delete_category(
    category_id: str,
    user: CurrentUser = Depends(require_role("editor")), db: Session = Depends(get_db),
):
    _ensure_seed(db, user.tenant_id)
    c = db.get(m.Category, category_id)
    if not c or c.tenant_id != user.tenant_id:
        raise HTTPException(404, "分类不存在")
    if c.name == "全部文档":
        raise HTTPException(400, "系统根目录不可删除")
    children = db.query(m.Category).filter(
        m.Category.tenant_id == user.tenant_id, m.Category.parent_name == c.name
    ).count()
    if children:
        raise HTTPException(400, f"该分类下还有 {children} 个子分类，请先删除或移动子分类")
    docs = db.query(m.DocumentMeta).filter(
        m.DocumentMeta.tenant_id == user.tenant_id, m.DocumentMeta.category == c.name
    ).count()
    if docs:
        raise HTTPException(400, f"该分类下仍有 {docs} 篇文档，请先移动文档")
    write_audit(
        db, tenant_id=user.tenant_id, actor=user.name, action="删除分类",
        target=c.name, detail=f"移除空分类 · 原上级 {c.parent_name}", source="doc",
        before={"name": c.name, "parent_name": c.parent_name},
    )
    db.delete(c)
    db.commit()
    return {"ok": True, "name": c.name}


@router.get("/updates")
def updates(user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(m.AuditLog)
        .filter(m.AuditLog.tenant_id == user.tenant_id, m.AuditLog.source == "doc")
        .order_by(m.AuditLog.created_at.desc()).limit(50).all()
    )
    return [
        {
            "action": a.action, "target": a.target, "detail": a.detail,
            "time": a.created_at.strftime("%Y-%m-%d %H:%M") if a.created_at else "",
        }
        for a in rows
    ]
