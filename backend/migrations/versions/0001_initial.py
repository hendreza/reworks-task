"""Original batches/updates tables, plus billing label and durable live-batch accounting."""

import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None


def upgrade() -> None:
    op.create_table(
        "batches",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("owner", sa.Text, nullable=False),
        sa.Column("request_key", sa.Text, nullable=False),
        sa.Column("report_date", sa.Text, nullable=False),
        sa.Column("created_at", sa.Text, nullable=False),
        sa.Column("mode", sa.Text, nullable=False),
        sa.Column("provider", sa.Text, nullable=False),
        sa.Column("model", sa.Text, nullable=False),
        sa.Column("state", sa.Text, nullable=False),
        sa.Column("row_count", sa.Integer, nullable=False),
        sa.Column("input_rate", sa.Float),
        sa.Column("output_rate", sa.Float),
        sa.Column("billing", sa.Text, nullable=False),
    )
    op.create_index("owner_request_key", "batches", ["owner", "request_key"], unique=True)
    op.create_index("owner_created", "batches", ["owner", "created_at"])
    op.create_table(
        "updates",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("batch_id", sa.Text, sa.ForeignKey("batches.id", ondelete="CASCADE"), nullable=False),
        sa.Column("position", sa.Integer, nullable=False),
        sa.Column("raw", sa.Text, nullable=False),
        sa.Column("data", sa.Text),
        sa.Column("error", sa.Text),
        sa.Column("attempts", sa.Text, nullable=False),
        sa.Column("injection_warning", sa.Integer, nullable=False),
        sa.Column("reported_days", sa.Integer),
        sa.Column("repeated", sa.Text, nullable=False),
        sa.Column("state", sa.Text, nullable=False),
    )
    op.create_index("updates_batch", "updates", ["batch_id"])
    op.create_table(
        "live_usage",
        sa.Column("batch_id", sa.Text, primary_key=True),
        sa.Column("owner", sa.Text, nullable=False),
        sa.Column("created_at", sa.Text, nullable=False),
    )
    op.create_index("live_usage_owner_created", "live_usage", ["owner", "created_at"])


def downgrade() -> None:
    op.drop_table("live_usage")
    op.drop_table("updates")
    op.drop_table("batches")
