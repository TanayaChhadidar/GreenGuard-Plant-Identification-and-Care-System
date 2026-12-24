"""Add optional phone column to users table.

Revision ID: 0003_add_user_phone
Revises: 0002_saved_diseases_plants
Create Date: 2026-12-24 18:20:00
"""

from alembic import op
import sqlalchemy as sa

revision = "0003_add_user_phone"
down_revision = "0002_saved_diseases_plants"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(sa.Column("phone", sa.String(length=30), nullable=True))


def downgrade():
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("phone")
