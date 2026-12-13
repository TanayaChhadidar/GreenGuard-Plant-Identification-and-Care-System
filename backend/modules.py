from flask_login import UserMixin
from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


class User(db.Model, UserMixin):
    """Registered application user account."""

    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False)
    password = db.Column(db.String(255), nullable=False)


class ScannedPlant(db.Model):
    """Identified plant saved to a user's garden collection."""

    __tablename__ = "scanned_plant"

    id = db.Column(db.Integer, primary_key=True)
    common_name = db.Column(db.String(255))
    scientific_name = db.Column(db.String(255))
    family = db.Column(db.String(255))
    genus = db.Column(db.String(255))
    confidence = db.Column(db.Float)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"))
    image_path = db.Column(db.Text)


class Reminder(db.Model):
    """Scheduled plant care task for a user."""

    __tablename__ = "reminders"

    id = db.Column(db.Integer, primary_key=True)
    plant_name = db.Column(db.String(100))
    reminder_type = db.Column(db.String(50))
    due_date = db.Column(db.Date)
    status = db.Column(db.String(20), default="Pending")
    email_sent = db.Column(db.Boolean, default=False)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"))
