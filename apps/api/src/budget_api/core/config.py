from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="BUDGET_", env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://budget:budget@127.0.0.1:5433/budget"
    backup_dir: Path = Path.home() / "budget-planner-backups"
    registration_open: bool = True
    cookie_secure: Literal["auto", "always", "never"] = "auto"
    session_days: int = 30
    login_max_failures: int = 8
    login_window_minutes: int = 15
    ai_url: str = "http://127.0.0.1:11434"  # Ollama
    ai_model: str = "llama3.1:8b"


@lru_cache
def get_settings() -> Settings:
    return Settings()
