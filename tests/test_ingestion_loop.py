"""上传解析 → 正文编辑 → 语义切分 → 审核发布闭环测试。"""
from __future__ import annotations

import io
import zipfile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.api.portal import UPLOAD_DIR
from backend.db import models as m
from backend.db.base import SessionLocal
from backend.main import app
from backend.ingestion.parser import ParseError, parse_file

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"

MD_SAMPLE = (
    "# 第一章 总则\n\n员工须遵守考勤规定。\n\n"
    "# 第二章 加班\n\n加班需提前申请。\n\n"
    "| 类型 | 审批 |\n|---|---|\n| 平日 | 主管 |\n"
).encode("utf-8")


def _token(c: TestClient) -> dict:
    r = c.post("/api/auth/login", json={"email": "admin@demo.com", "password": "demo1234"})
    assert r.status_code == 200
    return {"Authorization": "Bearer " + r.json()["access_token"]}


def _make_docx() -> bytes:
    xml = (
        f'<w:document xmlns:w="{W}"><w:body>'
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>报销制度</w:t></w:r></w:p>'
        '<w:p><w:r><w:t>员工报销需提交发票与审批单。</w:t></w:r></w:p>'
        '<w:tbl><w:tr><w:tc><w:r><w:t>项目</w:t></w:r></w:tc><w:tc><w:r><w:t>限额</w:t></w:r></w:tc></w:tr>'
        '<w:tr><w:tc><w:r><w:t>差旅</w:t></w:r></w:tc><w:tc><w:r><w:t>2000</w:t></w:r></w:tc></w:tr></w:tbl>'
        "</w:body></w:document>"
    ).encode("utf-8")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("word/document.xml", xml)
    return buf.getvalue()


def _make_pdf() -> bytes:
    pymupdf = pytest.importorskip("pymupdf")
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Chapter 1 Security Policy\nAll staff must follow SSO rules.")
    raw = doc.tobytes()
    doc.close()
    return raw


def _cleanup(ids: list[str], titles: list[str]) -> None:
    with SessionLocal() as db:
        for did in ids:
            folder = UPLOAD_DIR / "t1" / did
            if folder.is_dir():
                import shutil
                shutil.rmtree(folder, ignore_errors=True)
        if titles:
            db.query(m.AuditLog).filter(m.AuditLog.target.in_(titles)).delete(synchronize_session=False)
        db.commit()


def test_upload_markdown_parse_chunk_and_original():
    with TestClient(app) as c:
        h = _token(c)
        name = "闭环测试_制度.md"
        r = c.post(
            "/api/portal/documents/upload",
            files={"file": (name, MD_SAMPLE, "text/markdown")},
            data={"category": "制度规范", "tags": "考勤,闭环"},
            headers=h,
        )
        assert r.status_code == 201, r.text
        doc = r.json()
        did = doc["id"]
        try:
            assert doc["source_type"] == "text"
            assert doc["stage"] == "draft"
            assert doc["original_filename"] == name
            assert doc["chunk_count"] == 3
            assert "# 第一章 总则" in doc["content"]
            assert doc["tags"] == ["考勤", "闭环"]
            with SessionLocal() as db:
                chunks = db.execute(select(m.Chunk).where(m.Chunk.doc_id == did)).scalars().all()
                paths = {ch.section_path for ch in chunks}
                assert "制度规范 > 第一章 总则" in paths
                assert "制度规范 > 第二章 加班 > 表格" in paths
                assert all(not ch.active for ch in chunks)
                assert all(len(ch.embedding) > 0 for ch in chunks)
            dl = c.get(f"/api/portal/documents/{did}/original", headers=h)
            assert dl.status_code == 200
            assert dl.content == MD_SAMPLE
            logs = c.get("/api/audit?limit=30", headers=h).json()
            assert any(x["action"] == "上传文件并解析" and x["target"] == "闭环测试_制度" for x in logs)
        finally:
            c.delete(f"/api/portal/documents/{did}", headers=h)
            _cleanup([did], ["闭环测试_制度"])


def test_upload_docx_and_pdf_parsers():
    with TestClient(app) as c:
        h = _token(c)
        created = []
        titles = []
        try:
            for name, raw, parser in [
                ("闭环测试_报销.docx", _make_docx(), "docx"),
                ("闭环测试_安全.pdf", _make_pdf(), "pdf"),
            ]:
                r = c.post(
                    "/api/portal/documents/upload",
                    files={"file": (name, raw)},
                    data={"category": "制度规范"},
                    headers=h,
                )
                assert r.status_code == 201, r.text
                doc = r.json()
                created.append(doc["id"])
                titles.append(doc["title"])
                assert doc["source_type"] == parser
                assert doc["chunk_count"] >= (2 if parser == "docx" else 1)
                assert c.get(f"/api/portal/documents/{doc['id']}/original", headers=h).content == raw
                if parser == "docx":
                    assert "# 报销制度" in doc["content"]
                    assert "| 差旅 | 2000 |" in doc["content"]
                    with SessionLocal() as db:
                        paths = {ch.section_path for ch in db.query(m.Chunk).filter(m.Chunk.doc_id == doc["id"]).all()}
                        assert any("表格" in p for p in paths)
                else:
                    with SessionLocal() as db:
                        pages = {ch.page for ch in db.query(m.Chunk).filter(m.Chunk.doc_id == doc["id"]).all()}
                        assert 1 in pages
        finally:
            for did in created:
                c.delete(f"/api/portal/documents/{did}", headers=h)
            _cleanup(created, titles)


def test_upload_rejects_invalid_file():
    with TestClient(app) as c:
        h = _token(c)
        r = c.post("/api/portal/documents/upload", files={"file": ("bad.exe", b"MZ")}, headers=h)
        assert r.status_code == 400
        assert "不支持的文件类型" in r.json()["detail"]
        r2 = c.post("/api/portal/documents/upload", files={"file": ("empty.md", b"")}, headers=h)
        assert r2.status_code == 400
        assert "文件内容为空" in r2.json()["detail"]
        with pytest.raises(ParseError):
            parse_file("x.pdf", b"not a pdf")


def test_edit_content_rebuilds_chunks_and_requires_republish():
    with TestClient(app) as c:
        h = _token(c)
        name = "闭环测试_编辑.md"
        r = c.post(
            "/api/portal/documents/upload",
            files={"file": (name, MD_SAMPLE)},
            data={"category": "制度规范"},
            headers=h,
        )
        assert r.status_code == 201
        did = r.json()["id"]
        try:
            c.post(f"/api/portal/documents/{did}/stage", json={"action": "submit"}, headers=h)
            pub = c.post(f"/api/portal/documents/{did}/stage", json={"action": "publish"}, headers=h)
            assert pub.status_code == 200 and pub.json()["stage"] == "published"

            new_content = "# 修订版\n\n新版正文第一段。\n\n## 附则\n\n新版正文第二段。\n"
            edit = c.patch(f"/api/portal/documents/{did}", json={"content": new_content}, headers=h)
            assert edit.status_code == 200
            out = edit.json()
            assert out["stage"] == "draft", "已发布正文变更必须回退草稿，避免绕过审核"
            assert out["chunk_count"] == 2, "切片应随正文重建而非累积旧块"
            assert out["active_chunks"] == 0, "草稿切片不参与 RAG 检索"
            assert out["content"] == new_content

            with SessionLocal() as db:
                d = db.get(m.Document, did)
                chunks = db.execute(select(m.Chunk).where(m.Chunk.doc_id == did)).scalars().all()
                assert len(chunks) == 2
                assert all(ch.section_path.startswith("制度规范") for ch in chunks)
                assert all(ch.hash for ch in chunks)
                assert d.version == 2

            # 内容不变再次保存：不触发重建、审计无新增
            again = c.patch(f"/api/portal/documents/{did}", json={"content": new_content}, headers=h)
            assert again.status_code == 200
            assert again.json()["chunk_count"] == 2

            # 重新提交审核并发布后切片恢复激活
            c.post(f"/api/portal/documents/{did}/stage", json={"action": "submit"}, headers=h)
            final = c.post(f"/api/portal/documents/{did}/stage", json={"action": "publish"}, headers=h)
            assert final.json()["stage"] == "published"
            listed = next(x for x in c.get("/api/portal/documents", headers=h).json() if x["id"] == did)
            assert listed["active_chunks"] == listed["chunk_count"] == 2
        finally:
            c.delete(f"/api/portal/documents/{did}", headers=h)
            _cleanup([did], ["闭环测试_编辑"])
