"""Support multiple saved plants per species, scan links, and saved diseases.

Revision ID: 0002_saved_diseases_plants
Revises: 0001_initial_supabase
Create Date: 2026-12-22 19:00:00
"""

from alembic import op
import sqlalchemy as sa

revision = "0002_saved_diseases_plants"
down_revision = "0001_initial_supabase"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("saved_plants") as batch_op:
        batch_op.drop_constraint("uq_saved_plants_user_plant", type_="unique")
        batch_op.add_column(
            sa.Column(
                "scanned_plant_id",
                sa.Integer(),
                sa.ForeignKey("scanned_plants.id", ondelete="SET NULL"),
                nullable=True,
            )
        )
        batch_op.add_column(sa.Column("confidence", sa.Float(), nullable=True))
        batch_op.add_column(sa.Column("identification_details", sa.Text(), nullable=True))
        batch_op.create_index("ix_saved_plants_scanned_plant_id", ["scanned_plant_id"])
        batch_op.create_unique_constraint(
            "uq_saved_plants_user_scan", ["user_id", "scanned_plant_id"]
        )

    with op.batch_alter_table("disease_diagnosis") as batch_op:
        batch_op.add_column(sa.Column("causes", sa.Text(), nullable=True))
        batch_op.add_column(
            sa.Column(
                "is_saved",
                sa.Boolean(),
                nullable=False,
                server_default=sa.text("false"),
            )
        )
        batch_op.add_column(sa.Column("saved_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.create_index("ix_disease_diagnosis_is_saved", ["is_saved"])


def downgrade():
    with op.batch_alter_table("disease_diagnosis") as batch_op:
        batch_op.drop_index("ix_disease_diagnosis_is_saved")
        batch_op.drop_column("saved_at")
        batch_op.drop_column("is_saved")
        batch_op.drop_column("causes")

    with op.batch_alter_table("saved_plants") as batch_op:
        batch_op.drop_constraint("uq_saved_plants_user_scan", type_="unique")
        batch_op.drop_index("ix_saved_plants_scanned_plant_id")
        batch_op.drop_column("identification_details")
        batch_op.drop_column("confidence")
        batch_op.drop_column("scanned_plant_id")
        batch_op.create_unique_constraint("uq_saved_plants_user_plant", ["user_id", "plant_id"])
