from __future__ import annotations

import logging
import re
import time
import uuid

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.responses import Response

from app.core.logging import request_id_var

access_logger = logging.getLogger("aerotrack.access")
_REQUEST_ID = re.compile(r"^[A-Za-z0-9._-]{8,64}$")

# Sent with every response. The API serves JSON, so browsers must never sniff it into
# another type, frame it, or leak full URLs in the Referer header.
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
}
# JSON responses need no scripts, styles or frames. The interactive documentation pages
# load Swagger UI and ReDoc from a CDN, so they keep the browser defaults.
API_CONTENT_SECURITY_POLICY = "default-src 'none'; frame-ancestors 'none'"
_DOCS_PATHS = ("/docs", "/redoc")


def client_ip(request: Request, trust_proxy: bool) -> str:
    if trust_proxy:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip()
        real_ip = request.headers.get("x-real-ip")
        if real_ip:
            return real_ip.strip()
    return request.client.host if request.client else "unknown"


class RequestContextMiddleware(BaseHTTPMiddleware):
    """Assigns a request id, propagates it to logs and responses, and logs access."""

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        incoming = request.headers.get("x-request-id", "")
        request_id = incoming if _REQUEST_ID.match(incoming) else uuid.uuid4().hex
        token = request_id_var.set(request_id)
        started = time.perf_counter()
        try:
            response = await call_next(request)
        finally:
            request_id_var.reset(token)
        duration_ms = round((time.perf_counter() - started) * 1000, 1)
        response.headers["X-Request-ID"] = request_id
        for name, value in SECURITY_HEADERS.items():
            response.headers.setdefault(name, value)
        if not request.url.path.startswith(_DOCS_PATHS):
            response.headers.setdefault("Content-Security-Policy", API_CONTENT_SECURITY_POLICY)
        if request.url.path not in ("/health",):
            access_logger.info(
                "request",
                extra={
                    "request_id": request_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status": response.status_code,
                    "ms": duration_ms,
                },
            )
        return response


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Fixed-window per-IP rate limiting for ``/api`` routes.

    Counters live in the shared cache backend, so limits hold across instances when
    Redis is configured.
    """

    def __init__(self, app, *, limit_per_minute: int, trust_proxy: bool) -> None:
        super().__init__(app)
        self._limit = limit_per_minute
        self._trust_proxy = trust_proxy

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        if not request.url.path.startswith("/api/") or request.method == "OPTIONS":
            return await call_next(request)
        cache = request.app.state.container.cache
        now = time.time()
        window = int(now // 60)
        ip = client_ip(request, self._trust_proxy)
        count = await cache.incr(f"rl:{ip}:{window}", 61)
        remaining = max(0, self._limit - count)
        reset_in = int(60 - now % 60) + 1
        if count > self._limit:
            return JSONResponse(
                {
                    "error": {
                        "code": "rate_limited",
                        "message": "Too many requests. Please slow down.",
                        "request_id": request_id_var.get(),
                    }
                },
                status_code=429,
                headers={
                    "Retry-After": str(reset_in),
                    "X-RateLimit-Limit": str(self._limit),
                    "X-RateLimit-Remaining": "0",
                },
            )
        response = await call_next(request)
        response.headers["X-RateLimit-Limit"] = str(self._limit)
        response.headers["X-RateLimit-Remaining"] = str(remaining)
        return response
