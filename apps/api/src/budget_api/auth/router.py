from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse

from budget_api.auth import service
from budget_api.auth.deps import SESSION_COOKIE, CurrentUser
from budget_api.auth.models import User
from budget_api.auth.schemas import LoginIn, ProfileUpdate, RegisterIn, UserOut
from budget_api.core.config import Settings, get_settings
from budget_api.core.db import Db
from budget_api.core.errors import AppError, ErrorBody, errors
from budget_api.ledger.categories import add_default_categories
from budget_api.ledger.service import has_money_accounts

router = APIRouter(prefix="/auth", tags=["auth"])
Config = Annotated[Settings, Depends(get_settings)]


def _is_secure(request: Request, settings: Settings) -> bool:
    if settings.cookie_secure == "auto":
        # The web app proxies to us over plain HTTP and passes on the original scheme.
        proto = request.headers.get("x-forwarded-proto", request.url.scheme)
        return proto.split(",")[0].strip() == "https"
    return settings.cookie_secure == "always"


def _set_cookie(request: Request, response: Response, settings: Settings, token: str) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=settings.session_days * 86400,
        httponly=True,
        samesite="lax",
        secure=_is_secure(request, settings),
        path="/",
    )


@router.post("/register", status_code=201, responses=errors(403, 409))
def register(
    data: RegisterIn, request: Request, response: Response, db: Db, settings: Config
) -> UserOut:
    user = service.register(db, settings, data)
    add_default_categories(db, user.id)
    _set_cookie(request, response, settings, service.start_session(db, settings, user))
    return UserOut.model_validate(user)


@router.post(
    "/login",
    response_model=UserOut,
    responses=errors(401, 429),
)
def login(
    data: LoginIn, request: Request, response: Response, db: Db, settings: Config
) -> User | JSONResponse:
    user = service.authenticate(db, settings, data)
    if user is None:
        # Returned, not raised: raising would roll back the recorded failure.
        body = ErrorBody(code="wrong_credentials", message="Wrong email or password.")
        return JSONResponse(body.model_dump(), status_code=401)
    _set_cookie(request, response, settings, service.start_session(db, settings, user))
    return user


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: Db) -> None:
    if token := request.cookies.get(SESSION_COOKIE):
        service.end_session(db, token)
    response.delete_cookie(SESSION_COOKIE, path="/")


@router.get("/me", responses=errors(401))
def me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)


@router.patch("/me", responses=errors(401, 409))
def update_me(data: ProfileUpdate, user: CurrentUser, db: Db) -> UserOut:
    if data.currency is not None:
        # Relabelling recorded rupees as dollars would falsify every amount.
        db.refresh(user, with_for_update=True)
        if data.currency != user.currency and has_money_accounts(db, user):
            raise AppError(
                409, "currency_locked", "The currency can't change once you've added an account."
            )
    return UserOut.model_validate(service.update_profile(user, data))
