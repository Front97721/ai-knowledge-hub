"""数据源连接器：插件化注册，核心链路不感知具体来源。"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

import httpx


@dataclass
class DocMeta:
    doc_id: str
    title: str
    source_url: str
    source_type: str
    updated_at: str = ""
    extra: dict = field(default_factory=dict)


@dataclass
class RawDocument:
    meta: DocMeta
    content: str


class BaseConnector(Protocol):
    source_type: str

    def list_documents(self) -> list[DocMeta]: ...

    def fetch(self, doc_id: str) -> RawDocument: ...


class LocalFileConnector:
    """本地目录：Markdown / TXT，适合私有化与演示。"""

    source_type = "local"

    def __init__(self, root: str | Path):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)

    def list_documents(self) -> list[DocMeta]:
        out = []
        for path in sorted(self.root.rglob("*")):
            if path.suffix.lower() not in {".md", ".txt"}:
                continue
            out.append(
                DocMeta(
                    doc_id=str(path.relative_to(self.root)),
                    title=path.stem,
                    source_url=f"file://{path}",
                    source_type=self.source_type,
                    updated_at=str(int(path.stat().st_mtime)),
                )
            )
        return out

    def fetch(self, doc_id: str) -> RawDocument:
        path = self.root / doc_id
        return RawDocument(
            meta=DocMeta(doc_id, path.stem, f"file://{path}", self.source_type),
            content=path.read_text(encoding="utf-8"),
        )


class FeishuWikiConnector:
    """飞书知识库读侧连接器（Wiki API）。

    凭证缺失时抛出明确错误；写成独立适配器，替换 API 版本不影响核心。
    """

    source_type = "feishu_wiki"

    BASE_URL = "https://open.feishu.cn/open-apis"

    def __init__(self, app_id: str, app_secret: str, space_id: str):
        self.app_id = app_id
        self.app_secret = app_secret
        self.space_id = space_id
        self._token = ""
        self._client = httpx.Client(base_url=self.BASE_URL, timeout=20)

    def _tenant_token(self) -> str:
        if self._token:
            return self._token
        resp = self._client.post(
            "/auth/v3/tenant_access_token/internal",
            json={"app_id": self.app_id, "app_secret": self.app_secret},
        )
        resp.raise_for_status()
        data = resp.json()
        if data.get("code") != 0:
            raise RuntimeError(f"飞书鉴权失败: {data.get('msg')}")
        self._token = data["tenant_access_token"]
        return self._token

    def _headers(self) -> dict:
        return {"Authorization": f"Bearer {self._tenant_token()}"}

    def list_documents(self) -> list[DocMeta]:
        resp = self._client.get(
            "/wiki/v2/spaces/{}/nodes".format(self.space_id),
            headers=self._headers(),
            params={"page_size": 50},
        )
        resp.raise_for_status()
        items = resp.json().get("data", {}).get("items", [])
        return [
            DocMeta(
                doc_id=item["node_token"],
                title=item.get("title", ""),
                source_url=f"https://feishu.cn/wiki/{item['node_token']}",
                source_type=self.source_type,
            )
            for item in items
            if item.get("obj_type") == "docx"
        ]

    def fetch(self, doc_id: str) -> RawDocument:
        resp = self._client.get(
            f"/docx/v1/documents/{doc_id}/raw_content",
            headers=self._headers(),
        )
        resp.raise_for_status()
        content = resp.json().get("data", {}).get("content", "")
        return RawDocument(
            meta=DocMeta(doc_id, doc_id, f"https://feishu.cn/wiki/{doc_id}", self.source_type),
            content=content,
        )


class NotionConnector:
    """Notion 数据库读侧连接器（文档单向导入）。"""

    source_type = "notion"

    def __init__(self, token: str, database_id: str):
        self.token = token
        self.database_id = database_id
        self._client = httpx.Client(
            base_url="https://api.notion.com/v1",
            headers={"Authorization": f"Bearer {token}", "Notion-Version": "2022-06-28"},
            timeout=20,
        )

    def list_documents(self) -> list[DocMeta]:
        resp = self._client.post(f"/databases/{self.database_id}/query", json={"page_size": 50})
        resp.raise_for_status()
        return [
            DocMeta(
                doc_id=page["id"],
                title="".join(t["plain_text"] for t in page["properties"].get("Name", {}).get("title", [])),
                source_url=page.get("url", ""),
                source_type=self.source_type,
            )
            for page in resp.json().get("results", [])
        ]

    def fetch(self, doc_id: str) -> RawDocument:
        resp = self._client.get(f"/blocks/{doc_id}/children")
        resp.raise_for_status()
        texts = []
        for block in resp.json().get("results", []):
            rich = block.get("paragraph", {}).get("rich_text", [])
            if rich:
                texts.append("".join(t.get("plain_text", "") for t in rich))
        return RawDocument(
            meta=DocMeta(doc_id, doc_id, f"https://notion.so/{doc_id.replace('-', '')}", self.source_type),
            content="\n".join(texts),
        )


class InMemoryConnector:
    """测试与种子数据用：直接给文本。"""

    source_type = "memory"

    def __init__(self, documents: dict[str, str]):
        self.documents = documents

    def list_documents(self) -> list[DocMeta]:
        return [DocMeta(k, k, f"memory://{k}", self.source_type) for k in self.documents]

    def fetch(self, doc_id: str) -> RawDocument:
        return RawDocument(
            meta=DocMeta(doc_id, doc_id, f"memory://{doc_id}", self.source_type),
            content=self.documents[doc_id],
        )


def build_connector(source_type: str, config: dict):
    """连接器工厂：新增来源只在这里加一个分支。"""
    if source_type == "local":
        return LocalFileConnector(config.get("root", "./data/uploads"))
    if source_type == "feishu_wiki":
        return FeishuWikiConnector(
            config["app_id"], config["app_secret"], config["space_id"]
        )
    if source_type == "notion":
        return NotionConnector(config["token"], config["database_id"])
    if source_type == "memory":
        return InMemoryConnector(config.get("documents", {}))
    raise ValueError(f"未知数据源类型: {source_type}")
