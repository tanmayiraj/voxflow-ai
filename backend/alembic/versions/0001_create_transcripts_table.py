"""Create transcripts table.

Revision ID: 0001_create_transcripts
Revises:
Create Date: 2026-12-08 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0001_create_transcripts"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create the transcripts table and created_at index."""
    op.create_table(
        "transcripts",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("content", sa.Text(), nullable=False, server_default=""),
        sa.Column("language_mode", sa.String(length=32), nullable=False, server_default="hi-en"),
        sa.Column("source", sa.String(length=16), nullable=False, server_default="manual"),
        sa.Column("duration_seconds", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_transcripts_created_at"),
        "transcripts",
        ["created_at"],
        unique=False,
    )


def downgrade() -> None:
    """Drop the transcripts table and created_at index."""
    op.drop_index(op.f("ix_transcripts_created_at"), table_name="transcripts")
    op.drop_table("transcripts")
