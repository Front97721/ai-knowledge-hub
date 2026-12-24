"""语义切分：保留标题层级路径、表格独立成块、块间重叠、内容哈希。"""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import re

HEADING_RE = re.compile(r"^(#{1,6})\s+(.+)$")
TABLE_LINE_RE = re.compile(r"^\s*\|.*\|\s*$")


@dataclass
class ChunkData:
    content: str
    section_path: str
    page: int = 0
    token_count: int = 0
    hash: str = ""

    def __post_init__(self):
        self.token_count = max(1, len(self.content) // 2)
        self.hash = hashlib.sha256(self.content.encode("utf-8")).hexdigest()


def split_sections(text: str) -> list[tuple[str, list[str]]]:
    """按 Markdown 标题切出 (章节路径, 行列表)。无标题时整体作为一节。"""
    sections: list[tuple[str, list[str]]] = []
    stack: list[str] = []
    current: list[str] = []
    current_path = ""

    def flush():
        nonlocal current, current_path
        if current:
            sections.append((current_path, current))
            current = []

    for line in text.splitlines():
        match = HEADING_RE.match(line)
        if match:
            flush()
            level = len(match.group(1))
            title = match.group(2).strip()
            stack = stack[: level - 1]
            while len(stack) < level - 1:
                stack.append("")
            stack.append(title)
            current_path = " > ".join(p for p in stack if p)
        else:
            current.append(line)
    flush()
    return sections or [("", text.splitlines())]


def _split_long(text: str, size: int, overlap: int) -> list[str]:
    """按字符数切块，块间保留 overlap 字符重叠，避免语义断裂。"""
    if len(text) <= size:
        return [text.strip()] if text.strip() else []
    out: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        piece = text[start:end].strip()
        if piece:
            out.append(piece)
        if end >= len(text):
            break
        start = max(start + 1, end - overlap)
    return out


def semantic_chunk(
    text: str,
    *,
    chunk_size: int = 900,
    overlap: int = 200,
    source: str = "",
    page: int = 0,
) -> list[ChunkData]:
    """返回带章节路径与哈希的分块列表。表格行连续出现时独立成块。"""
    chunks: list[ChunkData] = []
    for section_path, lines in split_sections(text):
        buffer: list[str] = []
        table: list[str] = []

        def flush_buffer():
            nonlocal buffer
            body = "\n".join(buffer).strip()
            if body:
                for piece in _split_long(body, chunk_size, overlap):
                    chunks.append(
                        ChunkData(
                            content=piece,
                            section_path=section_path,
                            page=page,
                        )
                    )
            buffer = []

        def flush_table():
            nonlocal table
            if table:
                chunks.append(
                    ChunkData(
                        content="\n".join(table).strip(),
                        section_path=(section_path + " > 表格").strip(" >"),
                        page=page,
                    )
                )
                table = []

        for line in lines:
            if TABLE_LINE_RE.match(line):
                flush_buffer()
                table.append(line)
            else:
                flush_table()
                buffer.append(line)
        flush_table()
        flush_buffer()
    return chunks
