"""全局配置：全部可用环境变量覆盖，默认值保证零外部依赖启动。"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(exist_ok=True)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env", env_file_encoding="utf-8", extra="ignore"
    )

    database_url: str = f"sqlite:///{DATA_DIR / 'knowledge_hub.db'}"
    jwt_secret: str = "dev-only-secret"
    access_token_expire_minutes: int = 480

    embedding_provider: str = "mock"
    llm_provider: str = "mock"
    embedding_dim: int = 256
    llm_model: str = "gpt-4o-mini"
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"

    bm25_top_k: int = 50
    vector_top_k: int = 50
    rrf_k: int = 60
    rerank_top_n: int = 20
    context_top_n: int = 5
    max_context_tokens: int = 2400

    tool_timeout_ms: int = 5000
    circuit_breaker_threshold: int = 3

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
