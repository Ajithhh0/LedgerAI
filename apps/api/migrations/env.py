from logging.config import fileConfig

from alembic import context

import budget_api.auth.models
import budget_api.ledger.models
import budget_api.planning.models
import budget_api.spending.models
import budget_api.statements.models  # noqa: F401  (these register the tables)
from budget_api.core.db import Base, get_engine

if context.config.config_file_name:
    fileConfig(context.config.config_file_name, disable_existing_loggers=False)

with get_engine().connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata, compare_type=True)
    with context.begin_transaction():
        context.run_migrations()
