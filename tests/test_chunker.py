"""语义切分单元测试。"""
from backend.ingestion.chunker import semantic_chunk, split_sections


def test_heading_hierarchy():
    text = "# 制度规范\n## 考勤\n请假需提前申请。\n## 财务\n报销需票据。"
    sections = split_sections(text)
    assert sections[0][0] == "制度规范 > 考勤"
    assert sections[1][0] == "制度规范 > 财务"


def test_table_isolated():
    text = "普通段落。\n| 部门 | 金额 |\n| --- | --- |\n| 研发 | 100 |\n结尾段落。"
    chunks = semantic_chunk(text)
    assert any("表格" in c.section_path for c in chunks)
    assert any("| 研发 | 100 |" in c.content for c in chunks)


def test_overlap_and_hash():
    text = "".join("甲乙丙丁戊己庚辛"[i % 8] for i in range(2000))
    chunks = semantic_chunk(text, chunk_size=900, overlap=200)
    assert len(chunks) >= 2
    assert chunks[0].hash and chunks[0].content != chunks[1].content
    assert chunks[0].token_count > 0
    assert semantic_chunk("相同内容")[0].hash == semantic_chunk("相同内容")[0].hash
