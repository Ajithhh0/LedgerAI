import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from budget_api.auth.models import LoginFailure, User, UserSession
from budget_api.auth.schemas import LoginIn, ProfileUpdate, RegisterIn
from budget_api.core.config import Settings
from budget_api.core.errors import AppError

_hasher = PasswordHasher()
# Checked when the email is unknown, so both cases take the same time.
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _password_matches(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def register(db: Session, settings: Settings, data: RegisterIn) -> User:
    if not settings.registration_open:
        raise AppError(403, "registration_closed", "New accounts are turned off on this server.")
    user = User(
        email=data.email,
        password_hash=_hasher.hash(data.password.get_secret_value()),
        display_name=data.display_name,
        currency=data.currency.value,
        timezone=data.timezone,
    )
    try:
        # The unique constraint decides, so two simultaneous sign-ups cannot both win.
        with db.begin_nested():
            db.add(user)
    except IntegrityError as exc:
        raise AppError(409, "email_taken", "An account with this email already exists.") from exc
    return user


def authenticate(db: Session, settings: Settings, data: LoginIn) -> User | None:
    """Return the user, or None for wrong details. Failures are recorded for throttling."""
    now = datetime.now(UTC)
    window_start = now - timedelta(minutes=settings.login_window_minutes)
    failures = db.scalar(
        select(func.count())
        .select_from(LoginFailure)
        .where(LoginFailure.email == data.email, LoginFailure.at > window_start)
    )
    if (failures or 0) >= settings.login_max_failures:
        raise AppError(
            429,
            "too_many_attempts",
            f"Too many failed attempts. Try again in {settings.login_window_minutes} minutes.",
        )

    user = db.scalar(select(User).where(User.email == data.email))
    password = data.password.get_secret_value()
    if not _password_matches(user.password_hash if user else _DUMMY_HASH, password) or not user:
        db.add(LoginFailure(email=data.email, at=now))
        return None

    db.execute(delete(LoginFailure).where(LoginFailure.email == data.email))
    if _hasher.check_needs_rehash(user.password_hash):
        user.password_hash = _hasher.hash(password)
    return user


def start_session(db: Session, settings: Settings, user: User) -> str:
    """Create a session and return its token. The token itself is never stored."""
    now = datetime.now(UTC)
    db.execute(
        delete(UserSession).where(UserSession.user_id == user.id, UserSession.expires_at <= now)
    )
    token = secrets.token_urlsafe(32)
    db.add(
        UserSession(
            user_id=user.id,
            token_hash=_hash_token(token),
            expires_at=now + timedelta(days=settings.session_days),
        )
    )
    return token


def user_for_token(db: Session, token: str) -> User | None:
    return db.scalar(
        select(User)
        .join(UserSession, UserSession.user_id == User.id)
        .where(
            UserSession.token_hash == _hash_token(token),
            UserSession.expires_at > datetime.now(UTC),
        )
    )


def end_session(db: Session, token: str) -> None:
    db.execute(delete(UserSession).where(UserSession.token_hash == _hash_token(token)))


def reset_password(db: Session, user: User, password: str) -> None:
    """Set a new password, sign out every device, and lift any sign-in lockout."""
    user.password_hash = _hasher.hash(password)
    db.execute(delete(UserSession).where(UserSession.user_id == user.id))
    db.execute(delete(LoginFailure).where(LoginFailure.email == user.email))


def update_profile(user: User, data: ProfileUpdate) -> User:
    for field, value in data.model_dump(mode="json", exclude_none=True).items():
        setattr(user, field, value)
    return user
