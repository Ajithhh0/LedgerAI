from collections.abc import Iterator
from datetime import datetime
from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from sqlalchemy import DateTime, Engine, MetaData, create_engine
from sqlalchemy.orm import DeclarativeBase, Session

from budget_api.core.config import get_settings


class Base(DeclarativeBase):
    # Explicit names keep Alembic migrations stable across databases.
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(table_name)s_%(column_0_N_name)s",
            "uq": "uq_%(table_name)s_%(column_0_N_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_N_name)s",
            "pk": "pk_%(table_name)s",
        }
    )
    # Every timestamp is stored with a timezone; naive datetimes are a bug.
    type_annotation_map = {datetime: DateTime(timezone=True)}  # noqa: RUF012


@lru_cache
def get_engine() -> Engine:
    return create_engine(get_settings().database_url, pool_pre_ping=True)


def get_db() -> Iterator[Session]:
    """One request, one transaction: commit if the route succeeds, roll back if it raises."""
    with Session(get_engine(), expire_on_commit=False) as session, session.begin():
        yield session


# scope="function" makes the commit happen before the response is sent, so a client is
# never told that something was saved when the commit went on to fail.
Db = Annotated[Session, Depends(get_db, scope="function")]
