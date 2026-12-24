"""文件解析：把上传的 Markdown / 文本 / Word / PDF 统一转成结构化 Markdown。

- md / markdown / txt：标准库解码，零依赖
- docx：标准库 zipfile + ElementTree 解析标题层级与表格，零依赖
- pdf：可选 pymupdf（fitz），按页提取文本并保留页码

解析结果直接喂给 semantic_chunk，标题层级与表格行会被保留为章节路径与独立块。
"""
from __future__ import annotations

import re
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

SUPPORTED_EXTENSIONS = {".md", ".markdown", ".txt", ".docx", ".pdf"}
MAX_UPLOAD_BYTES = 10 * 1024 * 1024

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
W = f"{{{W_NS}}}"
HEADING_RE = re.compile(r"^(?:Heading|标题)\s*([1-6])$", re.I)


class ParseError(ValueError):
    """文件解析失败，映射为 HTTP 400。"""


def parse_file(filename: str, raw: bytes) -> tuple[str, str, list[tuple[int, str]] | None]:
    """返回 (markdown 正文, 解析器标识, 分页文本或 None)。"""
    if not raw:
        raise ParseError("文件内容为空")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise ParseError(f"文件超过 {MAX_UPLOAD_BYTES // 1024 // 1024} MB 上限")
    ext = Path(filename or "").suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        raise ParseError(f"不支持的文件类型 {ext or '无后缀'}，支持 md / txt / docx / pdf")
    if ext in {".md", ".markdown", ".txt"}:
        return _parse_text(raw), "text", None
    if ext == ".docx":
        return _parse_docx(raw), "docx", None
    return _parse_pdf(raw)


def _parse_text(raw: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            return raw.decode(enc).strip()
        except UnicodeDecodeError:
            continue
    raise ParseError("无法识别文本编码，请另存为 UTF-8 或 GB18030")


def _node_text(node: ET.Element) -> str:
    parts: list[str] = []
    for el in node.iter():
        if el.tag == W + "t":
            parts.append(el.text or "")
        elif el.tag == W + "tab":
            parts.append(" ")
        elif el.tag == W + "br":
            parts.append("\n")
    return "".join(parts).strip()


def _heading_level(p: ET.Element) -> int:
    ppr = p.find(W + "pPr")
    if ppr is None:
        return 0
    style = ppr.find(W + "pStyle")
    if style is not None:
        m = HEADING_RE.match(style.get(W + "val", ""))
        if m:
            return int(m.group(1))
    outline = ppr.find(W + "outlineLvl")
    if outline is not None:
        try:
            return int(outline.get(W + "val", "")) + 1
        except ValueError:
            return 0
    return 0


def _parse_docx(raw: bytes) -> str:
    try:
        with zipfile.ZipFile(__import__("io").BytesIO(raw)) as zf:
            xml = zf.read("word/document.xml")
    except (zipfile.BadZipFile, KeyError) as exc:
        raise ParseError("DOCX 文件损坏或缺少正文节点") from exc
    try:
        root = ET.fromstring(xml)
    except ET.ParseError as exc:
        raise ParseError("DOCX 正文 XML 解析失败") from exc
    body = root.find(W + "body")
    if body is None:
        raise ParseError("DOCX 缺少正文节点")
    blocks: list[str] = []
    for node in body:
        if node.tag == W + "p":
            text = _node_text(node)
            if not text:
                continue
            level = _heading_level(node)
            blocks.append(("#" * level + " " + text) if level else text)
        elif node.tag == W + "tbl":
            rows: list[list[str]] = []
            for tr in node.findall(W + "tr"):
                rows.append([_node_text(tc) for tc in tr.findall(W + "tc")])
            if not rows:
                continue
            cols = max(len(r) for r in rows)
            rows = [r + [""] * (cols - len(r)) for r in rows]
            table_lines = ["| " + " | ".join(rows[0]) + " |",
                           "| " + " | ".join(["---"] * cols) + " |"]
            table_lines += ["| " + " | ".join(r) + " |" for r in rows[1:]]
            blocks.append("\n".join(table_lines))
    text = "\n\n".join(blocks).strip()
    if not text:
        raise ParseError("DOCX 未提取到正文内容")
    return text


def _parse_pdf(raw: bytes) -> tuple[str, str, list[tuple[int, str]]]:
    try:
        import pymupdf
    except ImportError:
        try:
            import fitz as pymupdf  # type: ignore[no-redef]
        except ImportError as exc:
            raise ParseError("解析 PDF 需要安装 pymupdf（pip install pymupdf）") from exc
    try:
        doc = pymupdf.open(stream=raw, filetype="pdf")
    except Exception as exc:
        raise ParseError("PDF 文件损坏或加密") from exc
    pages: list[tuple[int, str]] = []
    try:
        for i, page in enumerate(doc, 1):
            text = (page.get_text("text") or "").strip()
            if text:
                pages.append((i, text))
    finally:
        doc.close()
    if not pages:
        raise ParseError("PDF 未提取到可检索文本，扫描件请先做 OCR")
    return "\n\n".join(t for _, t in pages), "pdf", pages
