from datetime import datetime, timezone

from flask_login import UserMixin
from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


def utcnow():
    """Return timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


class User(db.Model, UserMixin):
    """Registered application user account."""

    __tablename__ = "users"
    __table_args__ = (
        db.CheckConstraint("credits_remaining >= 0", name="ck_users_credits_non_negative"),
        db.CheckConstraint("bonus_credits >= 0", name="ck_users_bonus_non_negative"),
    )

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False, index=True)
    phone = db.Column(db.String(30))
    password = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(30), nullable=False, default="user", index=True)
    account_status = db.Column(db.String(20), nullable=False, default="active", index=True)
    weekly_credit_limit = db.Column(db.Integer, nullable=True)
    credits_remaining = db.Column(db.Integer, nullable=False, default=10)
    bonus_credits = db.Column(db.Integer, nullable=False, default=0)
    next_credit_reset_at = db.Column(db.DateTime(timezone=True))
    profile_image_path = db.Column(db.Text)
    last_login_at = db.Column(db.DateTime(timezone=True))
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    scanned_plants = db.relationship(
        "ScannedPlant", back_populates="user", cascade="all, delete-orphan", passive_deletes=True
    )
    saved_plants = db.relationship(
        "SavedPlant", back_populates="user", cascade="all, delete-orphan", passive_deletes=True
    )
    diagnoses = db.relationship(
        "DiseaseDiagnosis",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    reminders = db.relationship(
        "Reminder", back_populates="user", cascade="all, delete-orphan", passive_deletes=True
    )
    contact_messages = db.relationship(
        "ContactMessage", back_populates="user", passive_deletes=True
    )
    credit_transactions = db.relationship(
        "CreditTransaction",
        foreign_keys="CreditTransaction.user_id",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class Plant(db.Model):
    """Normalized botanical species catalog (3NF)."""

    __tablename__ = "plants"

    id = db.Column(db.Integer, primary_key=True)
    scientific_name = db.Column(db.String(255), unique=True, nullable=False, index=True)
    common_name = db.Column(db.String(255))
    family = db.Column(db.String(255))
    genus = db.Column(db.String(255))
    description = db.Column(db.Text)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    care_guideline = db.relationship(
        "CareGuideline",
        back_populates="plant",
        uselist=False,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    scans = db.relationship("ScannedPlant", back_populates="plant", passive_deletes=True)
    saved_entries = db.relationship("SavedPlant", back_populates="plant", passive_deletes=True)


class CareGuideline(db.Model):
    """Species-level plant maintenance instructions."""

    __tablename__ = "care_guidelines"

    id = db.Column(db.Integer, primary_key=True)
    plant_id = db.Column(
        db.Integer,
        db.ForeignKey("plants.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    watering_frequency = db.Column(db.String(120))
    sunlight = db.Column(db.String(120))
    soil_type = db.Column(db.String(120))
    humidity = db.Column(db.String(120))
    temperature_range = db.Column(db.String(120))
    fertilizing_schedule = db.Column(db.String(120))
    notes = db.Column(db.Text)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    plant = db.relationship("Plant", back_populates="care_guideline")


class ScannedPlant(db.Model):
    """Plant identification scan history."""

    __tablename__ = "scanned_plants"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    plant_id = db.Column(
        db.Integer, db.ForeignKey("plants.id", ondelete="SET NULL"), nullable=True, index=True
    )
    common_name = db.Column(db.String(255))
    scientific_name = db.Column(db.String(255), nullable=False, index=True)
    family = db.Column(db.String(255))
    genus = db.Column(db.String(255))
    confidence = db.Column(db.Float)
    image_path = db.Column(db.Text)
    identified_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, index=True
    )
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    user = db.relationship("User", back_populates="scanned_plants")
    plant = db.relationship("Plant", back_populates="scans")


class SavedPlant(db.Model):
    """Personal My Garden collection linking a user to a plant species."""

    __tablename__ = "saved_plants"
    __table_args__ = (
        db.UniqueConstraint("user_id", "scanned_plant_id", name="uq_saved_plants_user_scan"),
    )

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    plant_id = db.Column(
        db.Integer, db.ForeignKey("plants.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    scanned_plant_id = db.Column(
        db.Integer,
        db.ForeignKey("scanned_plants.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    nickname = db.Column(db.String(120))
    care_status = db.Column(db.String(50), nullable=False, default="Healthy")
    confidence = db.Column(db.Float)
    identification_details = db.Column(db.Text)
    notes = db.Column(db.Text)
    image_path = db.Column(db.Text)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    user = db.relationship("User", back_populates="saved_plants")
    plant = db.relationship("Plant", back_populates="saved_entries")
    scanned_plant = db.relationship("ScannedPlant")
    reminders = db.relationship("Reminder", back_populates="saved_plant", passive_deletes=True)
    diagnoses = db.relationship(
        "DiseaseDiagnosis", back_populates="saved_plant", passive_deletes=True
    )


class DiseaseDiagnosis(db.Model):
    """Plant disease detection history and explicitly saved diagnoses."""

    __tablename__ = "disease_diagnosis"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    saved_plant_id = db.Column(
        db.Integer,
        db.ForeignKey("saved_plants.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    crop_name = db.Column(db.String(150))
    crop_health = db.Column(db.String(30), nullable=False, default="unknown")
    disease_name = db.Column(db.String(255), nullable=False)
    scientific_name = db.Column(db.String(255))
    pathogen_type = db.Column(db.String(100))
    confidence = db.Column(db.Float)
    risk_level = db.Column(db.String(30))
    symptoms = db.Column(db.Text)
    causes = db.Column(db.Text)
    treatment_organic = db.Column(db.Text)
    treatment_chemical = db.Column(db.Text)
    preventive_measures = db.Column(db.Text)
    image_path = db.Column(db.Text)
    is_saved = db.Column(db.Boolean, nullable=False, default=False, index=True)
    saved_at = db.Column(db.DateTime(timezone=True))
    diagnosed_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, index=True
    )
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    user = db.relationship("User", back_populates="diagnoses")
    saved_plant = db.relationship("SavedPlant", back_populates="diagnoses")


class Reminder(db.Model):
    """Scheduled plant care task for a user."""

    __tablename__ = "reminders"
    __table_args__ = (
        db.Index("ix_reminders_user_status_due", "user_id", "status", "due_date"),
    )

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    saved_plant_id = db.Column(
        db.Integer,
        db.ForeignKey("saved_plants.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    plant_name = db.Column(db.String(100), nullable=False)
    reminder_type = db.Column(db.String(50), nullable=False)
    due_date = db.Column(db.Date, nullable=False, index=True)
    status = db.Column(db.String(20), nullable=False, default="Pending")
    completed_at = db.Column(db.DateTime(timezone=True))
    email_sent = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    user = db.relationship("User", back_populates="reminders")
    saved_plant = db.relationship("SavedPlant", back_populates="reminders")


class ContactMessage(db.Model):
    """User inquiries and feedback submitted via Contact Us."""

    __tablename__ = "contact_messages"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(120), nullable=False, index=True)
    topic = db.Column(db.String(80))
    message = db.Column(db.Text, nullable=False)
    status = db.Column(db.String(20), nullable=False, default="New")
    admin_notes = db.Column(db.Text)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow, index=True)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    user = db.relationship("User", back_populates="contact_messages")


class SystemSettings(db.Model):
    """Global system configuration including default weekly credits and maintenance mode."""

    __tablename__ = "system_settings"

    id = db.Column(db.Integer, primary_key=True)
    default_weekly_credits = db.Column(db.Integer, nullable=False, default=10)
    maintenance_mode = db.Column(db.Boolean, nullable=False, default=False)
    maintenance_message = db.Column(
        db.Text,
        nullable=False,
        default="GreenGuard is undergoing scheduled maintenance. Please check back shortly.",
    )
    updated_by = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class CreditTransaction(db.Model):
    """Ledger of Identification Credit reservations, deductions, releases, resets, and admin edits."""

    __tablename__ = "credit_transactions"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    admin_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    action = db.Column(db.String(30), nullable=False, index=True)
    service = db.Column(db.String(30), nullable=False, default="system")
    amount = db.Column(db.Integer, nullable=False)
    source_bucket = db.Column(db.String(20), nullable=False, default="base")
    balance_after = db.Column(db.Integer, nullable=False)
    status = db.Column(db.String(20), nullable=False, default="completed", index=True)
    reservation_key = db.Column(db.String(64), unique=True, nullable=True)
    reason = db.Column(db.Text)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow, index=True)

    user = db.relationship(
        "User", foreign_keys=[user_id], back_populates="credit_transactions"
    )
    admin = db.relationship("User", foreign_keys=[admin_id])


class ApiUsageLog(db.Model):
    """Telemetry log for external plant identification and disease diagnosis API calls."""

    __tablename__ = "api_usage_logs"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    endpoint = db.Column(db.String(50), nullable=False, index=True)
    provider = db.Column(db.String(40), nullable=False)
    http_status = db.Column(db.Integer, nullable=False)
    success = db.Column(db.Boolean, nullable=False, default=False, index=True)
    credit_deducted = db.Column(db.Boolean, nullable=False, default=False)
    latency_ms = db.Column(db.Integer)
    error_message = db.Column(db.Text)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow, index=True)


class Announcement(db.Model):
    """Admin-published system announcements displayed to users."""

    __tablename__ = "announcements"

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(160), nullable=False)
    message = db.Column(db.Text, nullable=False)
    level = db.Column(db.String(20), nullable=False, default="info")
    is_active = db.Column(db.Boolean, nullable=False, default=True, index=True)
    created_by = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow, index=True)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class AdminAuditLog(db.Model):
    """Immutable audit trail of all administrative mutations."""

    __tablename__ = "admin_audit_logs"

    id = db.Column(db.Integer, primary_key=True)
    admin_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    action = db.Column(db.String(80), nullable=False, index=True)
    target_type = db.Column(db.String(50), nullable=False)
    target_id = db.Column(db.String(64))
    details = db.Column(db.Text)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow, index=True)

    admin = db.relationship("User", foreign_keys=[admin_id])
