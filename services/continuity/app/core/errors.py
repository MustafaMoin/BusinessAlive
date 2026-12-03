"""Uniform error envelope: {"error": {"code", "message", "request_id"}}."""
import logging
import uuid

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError

log = logging.getLogger("businessalive.api")


class ApiError(HTTPException):
    def __init__(self, status_code: int, code: str, message: str, headers: dict | None = None):
        super().__init__(status_code=status_code, detail={"code": code, "message": message}, headers=headers)


def _rid(request: Request) -> str:
    return getattr(request.state, "request_id", None) or str(uuid.uuid4())


def _envelope(request: Request, status: int, code: str, message: str, headers=None, extra=None) -> JSONResponse:
    body = {"error": {"code": code, "message": message, "request_id": _rid(request)}}
    if extra:
        body["error"]["fields"] = extra
    return JSONResponse(status_code=status, content=body, headers=headers)


def install(app: FastAPI) -> None:
    @app.middleware("http")
    async def request_id_mw(request: Request, call_next):
        request.state.request_id = str(uuid.uuid4())
        response = await call_next(request)
        response.headers["X-Request-ID"] = request.state.request_id
        return response

    @app.exception_handler(HTTPException)
    async def http_exc(request: Request, exc: HTTPException):
        detail = exc.detail
        if isinstance(detail, dict) and "code" in detail:
            return _envelope(request, exc.status_code, detail["code"], detail.get("message", ""), exc.headers)
        return _envelope(request, exc.status_code, "HTTP_ERROR", str(detail), exc.headers)

    @app.exception_handler(RequestValidationError)
    async def validation_exc(request: Request, exc: RequestValidationError):
        # Report field locations and messages only; never echo submitted values (may contain PII).
        fields = [{"loc": [str(p) for p in e.get("loc", [])], "msg": e.get("msg", "")} for e in exc.errors()]
        return _envelope(request, 422, "VALIDATION_ERROR", "Some fields need attention.", extra=fields)

    async def storage_unavailable(request: Request, exc: Exception):
        # Continuity store unreachable / connection lost: never report success (FR-06, NFR-01).
        log.warning("storage unavailable request_id=%s path=%s err=%s", _rid(request), request.url.path,
                    type(exc).__name__)
        if request.url.path.startswith("/api/v1/public/") and request.url.path.endswith("/intents"):
            msg = "We could not save your request. Please try again. No confirmation has been issued."
        else:
            msg = "BusinessAlive storage is temporarily unavailable. Please try again shortly."
        return _envelope(request, 503, "STORAGE_UNAVAILABLE", msg, headers={"Retry-After": "5"})

    for exc_type in (OperationalError, InterfaceError, PoolTimeoutError, OSError, TimeoutError):
        app.add_exception_handler(exc_type, storage_unavailable)

    @app.exception_handler(Exception)
    async def unhandled(request: Request, exc: Exception):
        if isinstance(exc, (OperationalError, InterfaceError, PoolTimeoutError, OSError, TimeoutError)):
            return await storage_unavailable(request, exc)
        log.exception("unhandled error request_id=%s path=%s", _rid(request), request.url.path)
        return _envelope(request, 500, "INTERNAL_ERROR", "An unexpected error occurred")
