"""登录页对应的认证 API 测试：登录、/me、退出、审计留痕、失败锁定、忘记密码。"""
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.auth.security import hash_password
from backend.db.base import SessionLocal
from backend.db import models as m
from backend.main import app


def _login(c: TestClient, email: str = "admin@demo.com", password: str = "demo1234"):
    return c.post("/api/auth/login", json={"email": email, "password": password})


def test_login_success_and_me():
    with TestClient(app) as c:
        resp = _login(c)
        assert resp.status_code == 200
        body = resp.json()
        assert body["token_type"] == "bearer"
        assert body["role"] == "admin" and body["name"]
        me = c.get("/api/auth/me", headers={"Authorization": "Bearer " + body["access_token"]})
        assert me.status_code == 200
        assert me.json()["email"] == "admin@demo.com"


def test_role_accounts():
    with TestClient(app) as c:
        for email, role in [("editor@demo.com", "editor"), ("viewer@demo.com", "viewer")]:
            body = _login(c, email).json()
            assert body["role"] == role


def test_login_failure_writes_audit():
    with TestClient(app) as c:
        bad = _login(c, password="wrong-password")
        assert bad.status_code == 401
        assert bad.json()["detail"] == "邮箱或密码错误"
        token = _login(c).json()["access_token"]
        audit = c.get("/api/audit?limit=50", headers={"Authorization": "Bearer " + token}).json()
        assert any(x["action"] == "登录失败" and x["source"] == "system" for x in audit)
        assert any(x["action"] == "用户登录" and x["source"] == "system" for x in audit)


def test_logout_and_unauthenticated():
    with TestClient(app) as c:
        assert c.get("/api/auth/me").status_code == 401
        assert c.get("/api/portal/documents").status_code == 401
        token = _login(c).json()["access_token"]
        headers = {"Authorization": "Bearer " + token}
        assert c.post("/api/auth/logout", headers=headers).json() == {"ok": True}
        audit = c.get("/api/audit?limit=50", headers=headers).json()
        assert any(x["action"] == "退出登录" for x in audit)


def test_login_lockout_after_five_failures():
    with TestClient(app) as c:
        for _ in range(5):
            assert _login(c, "lockout@demo.com", "bad").status_code == 401
        limited = _login(c, "lockout@demo.com", "bad")
        assert limited.status_code == 429
        assert "登录失败次数过多" in limited.json()["detail"]


def _make_temp_user(email: str):
    with SessionLocal() as db:
        tenant = db.execute(select(m.Tenant)).scalars().first()
        db.add(m.User(id=f"u-{email}", tenant_id=tenant.id, email=email,
                      name="重置测试", role="viewer", hashed_password=hash_password("demo1234")))
        db.commit()


def _drop_temp_user(email: str):
    with SessionLocal() as db:
        db.query(m.AuditLog).filter(m.AuditLog.target == email).delete()
        db.query(m.User).filter(m.User.email == email).delete()
        db.commit()


def test_forgot_password_full_flow():
    email = "reset-flow@demo.com"
    _make_temp_user(email)
    try:
        with TestClient(app) as c:
            req = c.post("/api/auth/forgot-password", json={"email": email})
            assert req.status_code == 200
            code = req.json()["demo_code"]
            assert code and len(code) == 6 and code.isdigit()
            assert c.post("/api/auth/forgot-password", json={"email": email}).status_code == 429

            wrong = c.post("/api/auth/reset-password", json={
                "email": email, "code": "000000" if code != "000000" else "111111",
                "new_password": "NewPass2026",
            })
            assert wrong.status_code == 400
            assert c.post("/api/auth/reset-password", json={
                "email": email, "code": code, "new_password": "short",
            }).status_code == 400
            assert c.post("/api/auth/reset-password", json={
                "email": email, "code": code, "new_password": "demo1234",
            }).status_code == 400

            ok = c.post("/api/auth/reset-password", json={
                "email": email, "code": code, "new_password": "NewPass2026",
            })
            assert ok.status_code == 200
            assert _login(c, email, "demo1234").status_code == 401
            assert _login(c, email, "NewPass2026").status_code == 200
            assert c.post("/api/auth/reset-password", json={
                "email": email, "code": code, "new_password": "ThirdPass2026",
            }).status_code == 400

            token = _login(c, email, "NewPass2026").json()["access_token"]
            audit = c.get("/api/audit?limit=50", headers={"Authorization": "Bearer " + token}).json()
            actions = {x["action"] for x in audit if x["source"] == "system" and x["target"] == email}
            assert {"申请密码重置", "重置密码失败", "重置密码"} <= actions
    finally:
        _drop_temp_user(email)


def test_forgot_password_unknown_email():
    with TestClient(app) as c:
        for mail in ("ghost1@demo.com", "ghost2@demo.com"):
            resp = c.post("/api/auth/forgot-password", json={"email": mail})
            assert resp.status_code == 200
            assert resp.json()["demo_code"] is None
            assert c.post("/api/auth/reset-password", json={
                "email": mail, "code": "123456", "new_password": "NewPass2026",
            }).status_code == 400
        assert c.post("/api/auth/forgot-password", json={"email": "bad-email"}).status_code == 400
