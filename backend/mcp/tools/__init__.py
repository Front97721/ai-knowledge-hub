"""内置工具集：飞书多维表格写侧、知识库写入、通知。"""
from backend.mcp.gateway import gateway
from backend.mcp.tools.builtin import register_builtin_tools

register_builtin_tools(gateway)
