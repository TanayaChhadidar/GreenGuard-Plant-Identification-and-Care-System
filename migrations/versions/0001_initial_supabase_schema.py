"""Initial normalized Supabase PostgreSQL schema.

Revision ID: 0001_initial_supabase
Revises:
Create Date: 2026-12-22 18:00:00
"""

from alembic import op
import sqlalchemy as sa

revision = "0001_initial_supabase"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("email", sa.String(length=120), nullable=False),
        sa.Column("password", sa.String(length=255), nullable=False),
        sa.Column("role", sa.String(length=30), nullable=False, server_default="user"),
        sa.Column("profile_image_path", sa.Text(), nullable=True),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("email", name="uq_users_email"),
    )
    op.create_index("ix_users_email", "users", ["email"])
    op.create_index("ix_users_role", "users", ["role"])

    op.create_table(
        "plants",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("scientific_name", sa.String(length=255), nullable=False),
        sa.Column("common_name", sa.String(length=255), nullable=True),
        sa.Column("family", sa.String(length=255), nullable=True),
        sa.Column("genus", sa.String(length=255), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("scientific_name", name="uq_plants_scientific_name"),
    )
    op.create_index("ix_plants_scientific_name", "plants", ["scientific_name"])

    op.create_table(
        "care_guidelines",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "plant_id",
            sa.Integer(),
            sa.ForeignKey("plants.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("watering_frequency", sa.String(length=120), nullable=True),
        sa.Column("sunlight", sa.String(length=120), nullable=True),
        sa.Column("soil_type", sa.String(length=120), nullable=True),
        sa.Column("humidity", sa.String(length=120), nullable=True),
        sa.Column("temperature_range", sa.String(length=120), nullable=True),
        sa.Column("fertilizing_schedule", sa.String(length=120), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("plant_id", name="uq_care_guidelines_plant_id"),
    )
    op.create_index("ix_care_guidelines_plant_id", "care_guidelines", ["plant_id"])

    op.create_table(
        "scanned_plants",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column(
            "plant_id",
            sa.Integer(),
            sa.ForeignKey("plants.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("common_name", sa.String(length=255), nullable=True),
        sa.Column("scientific_name", sa.String(length=255), nullable=False),
        sa.Column("family", sa.String(length=255), nullable=True),
        sa.Column("genus", sa.String(length=255), nullable=True),
        sa.Column("confidence", sa.Float(), nullable=True),
        sa.Column("image_path", sa.Text(), nullable=True),
        sa.Column("identified_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_scanned_plants_user_id", "scanned_plants", ["user_id"])
    op.create_index("ix_scanned_plants_plant_id", "scanned_plants", ["plant_id"])
    op.create_index("ix_scanned_plants_scientific_name", "scanned_plants", ["scientific_name"])
    op.create_index("ix_scanned_plants_identified_at", "scanned_plants", ["identified_at"])

    op.create_table(
        "saved_plants",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "plant_id",
            sa.Integer(),
            sa.ForeignKey("plants.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("nickname", sa.String(length=120), nullable=True),
        sa.Column("care_status", sa.String(length=50), nullable=False, server_default="Healthy"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("image_path", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "plant_id", name="uq_saved_plants_user_plant"),
    )
    op.create_index("ix_saved_plants_user_id", "saved_plants", ["user_id"])
    op.create_index("ix_saved_plants_plant_id", "saved_plants", ["plant_id"])

    op.create_table(
        "disease_diagnosis",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column(
            "saved_plant_id",
            sa.Integer(),
            sa.ForeignKey("saved_plants.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("crop_name", sa.String(length=150), nullable=True),
        sa.Column("crop_health", sa.String(length=30), nullable=False, server_default="unknown"),
        sa.Column("disease_name", sa.String(length=255), nullable=False),
        sa.Column("scientific_name", sa.String(length=255), nullable=True),
        sa.Column("pathogen_type", sa.String(length=100), nullable=True),
        sa.Column("confidence", sa.Float(), nullable=True),
        sa.Column("risk_level", sa.String(length=30), nullable=True),
        sa.Column("symptoms", sa.Text(), nullable=True),
        sa.Column("treatment_organic", sa.Text(), nullable=True),
        sa.Column("treatment_chemical", sa.Text(), nullable=True),
        sa.Column("preventive_measures", sa.Text(), nullable=True),
        sa.Column("image_path", sa.Text(), nullable=True),
        sa.Column("diagnosed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_disease_diagnosis_user_id", "disease_diagnosis", ["user_id"])
    op.create_index("ix_disease_diagnosis_saved_plant_id", "disease_diagnosis", ["saved_plant_id"])
    op.create_index("ix_disease_diagnosis_diagnosed_at", "disease_diagnosis", ["diagnosed_at"])

    op.create_table(
        "reminders",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "saved_plant_id",
            sa.Integer(),
            sa.ForeignKey("saved_plants.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("plant_name", sa.String(length=100), nullable=False),
        sa.Column("reminder_type", sa.String(length=50), nullable=False),
        sa.Column("due_date", sa.Date(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="Pending"),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("email_sent", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_reminders_user_id", "reminders", ["user_id"])
    op.create_index("ix_reminders_due_date", "reminders", ["due_date"])
    op.create_index("ix_reminders_user_status_due", "reminders", ["user_id", "status", "due_date"])

    op.create_table(
        "contact_messages",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("email", sa.String(length=120), nullable=False),
        sa.Column("topic", sa.String(length=80), nullable=True),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="New"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_contact_messages_email", "contact_messages", ["email"])
    op.create_index("ix_contact_messages_created_at", "contact_messages", ["created_at"])


def downgrade():
    op.drop_table("contact_messages")
    op.drop_table("reminders")
    op.drop_table("disease_diagnosis")
    op.drop_table("saved_plants")
    op.drop_table("scanned_plants")
    op.drop_table("care_guidelines")
    op.drop_table("plants")
    op.drop_table("users")
