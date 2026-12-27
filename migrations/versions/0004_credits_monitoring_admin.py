"""Add Identification Credits, monitoring, settings, announcements, and audit logs.

Revision ID: 0004_credits_monitoring_admin
Revises: 0003_add_user_phone
Create Date: 2026-12-28 00:10:00
"""

from alembic import op
import sqlalchemy as sa

revision = "0004_credits_monitoring_admin"
down_revision = "0003_add_user_phone"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(
            sa.Column(
                "account_status",
                sa.String(length=20),
                nullable=False,
                server_default="active",
            )
        )
        batch_op.add_column(sa.Column("weekly_credit_limit", sa.Integer(), nullable=True))
        batch_op.add_column(
            sa.Column(
                "credits_remaining",
                sa.Integer(),
                nullable=False,
                server_default="10",
            )
        )
        batch_op.add_column(
            sa.Column(
                "bonus_credits",
                sa.Integer(),
                nullable=False,
                server_default="0",
            )
        )
        batch_op.add_column(
            sa.Column("next_credit_reset_at", sa.DateTime(timezone=True), nullable=True)
        )
        batch_op.create_index("ix_users_account_status", ["account_status"])

    with op.batch_alter_table("contact_messages") as batch_op:
        batch_op.add_column(sa.Column("admin_notes", sa.Text(), nullable=True))
        batch_op.add_column(
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("CURRENT_TIMESTAMP"),
            )
        )

    op.create_table(
        "system_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("default_weekly_credits", sa.Integer(), nullable=False, server_default="10"),
        sa.Column("maintenance_mode", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column(
            "maintenance_message",
            sa.Text(),
            nullable=False,
            server_default="GreenGuard is undergoing scheduled maintenance. Please check back shortly.",
        ),
        sa.Column(
            "updated_by",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )

    op.create_table(
        "credit_transactions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "admin_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("action", sa.String(length=30), nullable=False),
        sa.Column("service", sa.String(length=30), nullable=False, server_default="system"),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("source_bucket", sa.String(length=20), nullable=False, server_default="base"),
        sa.Column("balance_after", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="completed"),
        sa.Column("reservation_key", sa.String(length=64), nullable=True, unique=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_credit_transactions_user_id", "credit_transactions", ["user_id"])
    op.create_index("ix_credit_transactions_action", "credit_transactions", ["action"])
    op.create_index("ix_credit_transactions_status", "credit_transactions", ["status"])
    op.create_index("ix_credit_transactions_created_at", "credit_transactions", ["created_at"])

    op.create_table(
        "api_usage_logs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("endpoint", sa.String(length=50), nullable=False),
        sa.Column("provider", sa.String(length=40), nullable=False),
        sa.Column("http_status", sa.Integer(), nullable=False),
        sa.Column("success", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("credit_deducted", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("latency_ms", sa.Integer(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_api_usage_logs_user_id", "api_usage_logs", ["user_id"])
    op.create_index("ix_api_usage_logs_endpoint", "api_usage_logs", ["endpoint"])
    op.create_index("ix_api_usage_logs_success", "api_usage_logs", ["success"])
    op.create_index("ix_api_usage_logs_created_at", "api_usage_logs", ["created_at"])

    op.create_table(
        "announcements",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("level", sa.String(length=20), nullable=False, server_default="info"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column(
            "created_by",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_announcements_is_active", "announcements", ["is_active"])
    op.create_index("ix_announcements_created_at", "announcements", ["created_at"])

    op.create_table(
        "admin_audit_logs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "admin_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("action", sa.String(length=80), nullable=False),
        sa.Column("target_type", sa.String(length=50), nullable=False),
        sa.Column("target_id", sa.String(length=64), nullable=True),
        sa.Column("details", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_admin_audit_logs_admin_id", "admin_audit_logs", ["admin_id"])
    op.create_index("ix_admin_audit_logs_action", "admin_audit_logs", ["action"])
    op.create_index("ix_admin_audit_logs_created_at", "admin_audit_logs", ["created_at"])


def downgrade():
    op.drop_table("admin_audit_logs")
    op.drop_table("announcements")
    op.drop_table("api_usage_logs")
    op.drop_table("credit_transactions")
    op.drop_table("system_settings")

    with op.batch_alter_table("contact_messages") as batch_op:
        batch_op.drop_column("updated_at")
        batch_op.drop_column("admin_notes")

    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_index("ix_users_account_status")
        batch_op.drop_column("next_credit_reset_at")
        batch_op.drop_column("bonus_credits")
        batch_op.drop_column("credits_remaining")
        batch_op.drop_column("weekly_credit_limit")
        batch_op.drop_column("account_status")
