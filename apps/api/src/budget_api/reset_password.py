"""Set a new password from the computer that hosts the app."""

import sys
from getpass import getpass

from sqlalchemy import select
from sqlalchemy.orm import Session

import budget_api.ledger.models
import budget_api.planning.models
import budget_api.statements.models  # noqa: F401  (registers every table)
from budget_api.auth import service
from budget_api.auth.models import User
from budget_api.auth.schemas import PASSWORD_MAX, PASSWORD_MIN
from budget_api.core.db import get_engine


def _ask_password() -> str:
    while True:
        password = getpass(f"New password (at least {PASSWORD_MIN} characters, stays hidden): ")
        if not PASSWORD_MIN <= len(password) <= PASSWORD_MAX:
            print(f"Use between {PASSWORD_MIN} and {PASSWORD_MAX} characters.")
        elif getpass("Type it again: ") != password:
            print("Those didn't match.")
        else:
            return password


def main() -> None:
    with Session(get_engine()) as db, db.begin():
        emails = list(db.scalars(select(User.email).order_by(User.created_at)))
        if not emails:
            sys.exit("There are no accounts yet. Create one in the app.")
        print("Accounts:", ", ".join(emails))
        email = input(f"Email [{emails[0]}]: ").strip().lower() or emails[0]
        user = db.scalar(select(User).where(User.email == email))
        if user is None:
            sys.exit(f"No account uses {email}.")
        service.reset_password(db, user, _ask_password())
    print("Password changed. Sign in again on each device.")


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        sys.exit("\nNothing changed.")
