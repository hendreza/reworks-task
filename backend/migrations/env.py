import os

from alembic import context

from eod.store import make_engine, metadata

engine = make_engine(context.config.attributes.get("database") or os.environ["REWORKS_DB"])
with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=metadata, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()
engine.dispose()
