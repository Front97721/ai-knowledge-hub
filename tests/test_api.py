"""API 全链路冒烟测试。"""
from fastapi.testclient import TestClient

from backend.main import app

TOKEN = None
HEADERS = {}


def setup_module():
    global TOKEN, HEADERS
    client = TestClient(app)
    client.__enter__()
    resp = client.post("/api/auth/login", json={"email": "admin@demo.com", "password": "demo1234"})
    TOKEN = resp.json()["access_token"]
    HEADERS["Authorization"] = f"Bearer {TOKEN}"
    client.__exit__(None, None, None)


def test_login_and_health():
    with TestClient(app) as c:
        assert c.get("/api/health").json()["status"] == "ok"
        assert c.get("/api/auth/me", headers=HEADERS).json()["role"] == "admin"


def test_rag_answer_with_refs():
    with TestClient(app) as c:
        resp = c.post("/api/chat", headers=HEADERS, json={"question": "请假流程是什么？"})
        assert resp.status_code == 200
        assert "refs" in resp.text and "delta" in resp.text
        assert "员工手册" in resp.text


def test_agent_hitl_resume():
    with TestClient(app) as c:
        run = c.post(
            "/api/agent/run",
            headers=HEADERS,
            json={"question": "把客户档案更新写入飞书多维表格", "thread_id": "test-hitl-1"},
        ).json()
        assert run["intent"] == "write"
        assert run["status"] == "interrupted"
        decision = c.post(
            f"/api/approvals/{run['approval_id']}/decide",
            headers=HEADERS,
            json={"decision": "approve"},
        )
        assert decision.status_code == 200
        assert decision.json()["status"] == "success"


def test_workflow_and_audit():
    with TestClient(app) as c:
        wf = c.get("/api/workflows", headers=HEADERS).json()[0]
        run = c.post(f"/api/workflows/{wf['id']}/run", headers=HEADERS)
        assert run.status_code == 200
        assert run.json()["status"] == "success"
        audit = c.get("/api/audit", headers=HEADERS).json()
        assert any(item["source"] == "flow" for item in audit)
