"""FastAPI application entrypoint for Trinetra (Scam Shield+)."""

import logging
from pathlib import Path
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.config import get_settings
from app.routers.api import router as api_router
from app.services.rate_limit import SlidingWindowRateLimiter

logger = logging.getLogger("trinetra.api")
settings = get_settings()
rate_limiter = SlidingWindowRateLimiter(requests_per_minute=settings.rate_limit_rpm)

app = FastAPI(
    title="Trinetra (Scam Shield+) API",
    description="Voice deepfake screening, Eidos speaker verification, scam-pattern checks, family alerts, and cybercrime evidence PDFs.",
    version="2.0.0",
)

# Allow localhost, ngrok, and deployed web frontends
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition", "X-Request-Id"],
)


@app.middleware("http")
async def security_and_rate_limit_middleware(request: Request, call_next):
    """Attach request IDs, security headers, and rate-limit audio scan endpoints."""
    request_id = request.headers.get("X-Request-Id") or f"req_{uuid.uuid4().hex[:12]}"
    start = time.monotonic()

    if request.method == "POST" and request.url.path in ("/api/analyze", "/api/enroll"):
        forwarded = request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        client_ip = forwarded or (request.client.host if request.client else "unknown")
        allowed, retry_after = rate_limiter.allow(client_ip)
        if not allowed:
            return JSONResponse(
                status_code=429,
                content={
                    "detail": f"Too many audio requests. Please wait {retry_after}s and try again."
                },
                headers={
                    "Retry-After": str(retry_after),
                    "X-Request-Id": request_id,
                },
            )

    response = await call_next(request)
    elapsed_ms = int((time.monotonic() - start) * 1000)

    response.headers["X-Request-Id"] = request_id
    response.headers["X-Response-Time-Ms"] = str(elapsed_ms)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    """Return clean JSON on unexpected runtime errors without leaking internals."""
    logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "An unexpected internal error occurred. Please retry."},
    )


app.include_router(api_router)


@app.get("/health", tags=["Health"])
async def health_check() -> dict[str, object]:
    """Readiness check indicating whether required configuration is present."""
    has_key = bool(
        settings.detectif_api_key
        and settings.detectif_api_key != "your_detectif_api_key_here"
    )
    return {
        "status": "ok",
        "service": "scam-shield-plus",
        "app_name": "Trinetra",
        "version": "2.0.0",
        "detectif_configured": has_key,
        "ntfy_configured": bool(settings.ntfy_topic),
    }


def _resolve_spa_dir() -> Path | None:
    """Locate built frontend directory for unified production deployments."""
    if settings.static_dir.is_dir() and (settings.static_dir / "index.html").is_file():
        return settings.static_dir
    if settings.serve_frontend:
        sibling_dist = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
        if sibling_dist.is_dir() and (sibling_dist / "index.html").is_file():
            return sibling_dist
    return None


_SPA_DIR = _resolve_spa_dir()
if _SPA_DIR is not None:
    assets_dir = _SPA_DIR / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="spa-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        """Serve built React frontend files or fallback to index.html."""
        candidate = (_SPA_DIR / full_path).resolve()
        if (
            full_path
            and candidate.is_file()
            and str(candidate).startswith(str(_SPA_DIR.resolve()))
        ):
            return FileResponse(str(candidate))
        return FileResponse(str(_SPA_DIR / "index.html"))
