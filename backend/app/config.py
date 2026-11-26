"""Application configuration loaded from environment variables via python-dotenv."""

from functools import lru_cache
import os
from pathlib import Path
from dotenv import load_dotenv

# Load .env from the backend root directory if present, then fallback to cwd
_BACKEND_DIR = Path(__file__).resolve().parent.parent
load_dotenv(dotenv_path=_BACKEND_DIR / ".env")
load_dotenv()


def _parse_int(value: str, default: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


class Settings:
    """Runtime settings for Trinetra (Scam Shield+)."""

    def __init__(self) -> None:
        self.detectif_api_key: str = os.getenv("DETECTIF_API_KEY", "").strip()
        self.ntfy_topic: str = os.getenv("NTFY_TOPIC", "").strip()
        self.gemini_api_key: str = os.getenv("GEMINI_API_KEY", "").strip()
        self.groq_api_key: str = os.getenv("GROQ_API_KEY", "").strip()
        self.detectif_base_url: str = os.getenv(
            "DETECTIF_BASE_URL", "https://platform.detectif.ai"
        ).rstrip("/")
        self.ntfy_base_url: str = os.getenv(
            "NTFY_BASE_URL", "https://ntfy.sh"
        ).rstrip("/")

        raw_origins = os.getenv("ALLOWED_ORIGINS", "*").strip()
        if raw_origins == "*" or not raw_origins:
            self.allowed_origins: list[str] = ["*"]
        else:
            self.allowed_origins = [
                origin.strip() for origin in raw_origins.split(",") if origin.strip()
            ]

        self.rate_limit_rpm: int = max(0, _parse_int(os.getenv("RATE_LIMIT_RPM", "60"), 60))
        self.serve_frontend: bool = os.getenv("SERVE_FRONTEND", "false").lower() in (
            "1",
            "true",
            "yes",
        )
        self.static_dir: Path = Path(
            os.getenv("STATIC_DIR", str(_BACKEND_DIR / "static"))
        )

        self.min_audio_seconds: float = 4.0
        self.max_audio_seconds: float = 300.0
        self.max_audio_bytes: int = 100 * 1024 * 1024  # 100 MB


@lru_cache
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
