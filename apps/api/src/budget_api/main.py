from collections.abc import Awaitable, Callable
from datetime import datetime

from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import text

from budget_api.assistant.router import router as assistant_router
from budget_api.auth.deps import CurrentUser
from budget_api.auth.router import router as auth_router
from budget_api.bills.router import router as bills_router
from budget_api.core.backups import last_backup
from budget_api.core.config import get_settings
from budget_api.core.db import Db
from budget_api.core.errors import ErrorBody, errors, install_error_handler
from budget_api.ledger.router import router as ledger_router
from budget_api.planning.router import router as planning_router
from budget_api.spending.router import router as spending_router
from budget_api.statements.router import router as statements_router

CLIENT_HEADER = "x-budget-client"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


class Health(BaseModel):
    status: str


class BackupOut(BaseModel):
    last_at: datetime | None


app = FastAPI(
    title="LedgerAI API",
    version="0.1.0",
    openapi_url="/api/v1/openapi.json",
    docs_url="/api/v1/docs",
    redoc_url=None,
    generate_unique_id_function=lambda route: route.name,
)
install_error_handler(app)


@app.middleware("http")
async def block_cross_site_writes(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    """CSRF guard. Another site cannot add a custom header without a CORS preflight,
    and this API never answers one."""
    if request.method not in SAFE_METHODS and CLIENT_HEADER not in request.headers:
        body = ErrorBody(code="missing_client_header", message="Missing X-Budget-Client header.")
        return JSONResponse(body.model_dump(), status_code=403)
    return await call_next(request)


api = APIRouter(prefix="/api/v1")
api.include_router(auth_router)
api.include_router(ledger_router)
api.include_router(planning_router)
api.include_router(statements_router)
api.include_router(bills_router)
api.include_router(spending_router)
api.include_router(assistant_router)


@api.get("/health", tags=["system"])
def health(db: Db) -> Health:
    db.execute(text("SELECT 1"))
    return Health(status="ok")


@api.get("/backup", tags=["system"], responses=errors(401))
def get_backup(user: CurrentUser) -> BackupOut:
    """When the last whole backup was made."""
    return BackupOut(last_at=last_backup(get_settings().backup_dir))


app.include_router(api)
