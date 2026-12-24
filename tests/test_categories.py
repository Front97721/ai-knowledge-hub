"""文档目录树测试：层级结构、计数、子分类增删改与循环/删除保护。"""
from fastapi.testclient import TestClient

from backend.db.base import SessionLocal
from backend.db import models as m
from backend.main import app


def _admin_headers(c: TestClient) -> dict:
    token = c.post("/api/auth/login", json={"email": "admin@demo.com", "password": "demo1234"}).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def _cleanup(names: list[str]) -> None:
    with SessionLocal() as db:
        db.query(m.AuditLog).filter(m.AuditLog.target.in_(names)).delete(synchronize_session=False)
        db.query(m.Category).filter(m.Category.name.in_(names)).delete(synchronize_session=False)
        db.commit()


def test_category_tree_structure_and_counts():
    with TestClient(app) as c:
        h = _admin_headers(c)
        cats = c.get("/api/portal/categories", headers=h).json()
        by_name = {x["name"]: x for x in cats}
        assert by_name["全部文档"]["parent_name"] == ""
        assert by_name["全部文档"]["count"] == 5
        assert by_name["制度规范"]["parent_name"] == "全部文档"
        assert by_name["制度规范"]["count"] == 2
        assert by_name["人力资源"]["parent_name"] == "全部文档"
        assert by_name["产品资料"]["parent_name"] == "全部文档"
        assert by_name["客户资料"]["parent_name"] == "全部文档"
        assert by_name["考勤管理"]["parent_name"] == "制度规范"
        assert by_name["功能手册"]["parent_name"] == "产品资料"
        assert by_name["客户常见问题"]["parent_name"] == "客户资料"
        assert by_name["入职指引"]["parent_name"] == "人力资源"


def test_category_crud_and_guards():
    names = ["pytest-子节点", "pytest-改名", "pytest-空分类"]
    with TestClient(app) as c:
        h = _admin_headers(c)
        try:
            r = c.post("/api/portal/categories", json={"name": names[0], "parent_name": "制度规范"}, headers=h)
            assert r.status_code == 201
            cid = r.json()["id"]
            assert c.post("/api/portal/categories", json={"name": names[0], "parent_name": "制度规范"}, headers=h).status_code == 400
            assert c.post("/api/portal/categories", json={"name": "pytest-孤儿", "parent_name": "不存在的上级"}, headers=h).status_code == 400
            assert c.patch(f"/api/portal/categories/{cid}", json={"parent_name": names[0]}, headers=h).status_code == 400

            ren = c.patch(f"/api/portal/categories/{cid}", json={"name": names[1]}, headers=h)
            assert ren.status_code == 200 and ren.json()["name"] == names[1]
            assert c.delete(f"/api/portal/categories/{cid}", headers=h).status_code == 200

            cats = {x["name"]: x["id"] for x in c.get("/api/portal/categories", headers=h).json()}
            assert c.delete(f"/api/portal/categories/{cats['制度规范']}", headers=h).status_code == 400
            assert c.delete(f"/api/portal/categories/{cats['产品资料']}", headers=h).status_code == 400
            assert c.delete(f"/api/portal/categories/{cats['全部文档']}", headers=h).status_code == 400

            empty = c.post("/api/portal/categories", json={"name": names[2], "parent_name": "全部文档"}, headers=h).json()
            assert c.delete(f"/api/portal/categories/{empty['id']}", headers=h).status_code == 200
        finally:
            _cleanup(names + ["pytest-孤儿"])
