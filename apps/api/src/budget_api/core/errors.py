from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel


class ErrorBody(BaseModel):
    code: str
    message: str


def errors(*statuses: int) -> dict[int | str, dict[str, Any]]:
    """Document these error statuses, so the generated client knows their shape."""
    return {status: {"model": ErrorBody} for status in statuses}


class AppError(Exception):
    """An expected failure, with a stable code for the client and a message for people."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def install_error_handler(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle(_: Request, exc: AppError) -> JSONResponse:
        body = ErrorBody(code=exc.code, message=exc.message)
        return JSONResponse(body.model_dump(), status_code=exc.status)
