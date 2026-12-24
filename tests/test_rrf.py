"""RRF 融合单元测试。"""
from backend.retrieval.fusion import rrf


def test_rrf_formula():
    result = dict(rrf([["a", "b", "c"], ["b", "a", "d"]], k=60))
    # a: 1/61 + 1/62, b: 1/62 + 1/61 —— 两者相等
    assert abs(result["a"] - result["b"]) < 1e-9
    assert result["a"] > result["c"]
    assert result["b"] > result["d"]


def test_rrf_single_ranking():
    result = rrf([["x", "y", "z"]], k=0)
    assert [doc for doc, _ in result] == ["x", "y", "z"]
    assert result[0][1] == 1.0


def test_rrf_rewards_consensus():
    result = dict(rrf([["a", "b"], ["a", "b"]], k=60))
    assert result["a"] > result["b"]
    assert result["a"] == 2 / 61
