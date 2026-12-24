from typing import Annotated

from fastapi import Depends, Request

from budget_api.auth import service
from budget_api.auth.models import User
from budget_api.core.db import Db
from budget_api.core.errors import AppError

SESSION_COOKIE = "budget_session"


def get_current_user(request: Request, db: Db) -> User:
    token = request.cookies.get(SESSION_COOKIE)
    user = service.user_for_token(db, token) if token else None
    if user is None:
        raise AppError(401, "not_signed_in", "Please sign in.")
    return user


# Every route that touches personal data takes this, and filters by its id.
CurrentUser = Annotated[User, Depends(get_current_user, scope="function")]
