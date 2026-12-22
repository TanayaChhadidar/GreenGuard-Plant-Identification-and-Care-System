"""Modular API routes for Auth, My Garden, Scans, Diagnoses, Reminders, Contact, and Admin."""

from datetime import date, datetime
import json
import re

from flask import Blueprint, current_app, g, jsonify, request
from flask_login import login_user, logout_user

try:
    from backend.auth import (
        ALLOWED_ROLES,
        admin_required,
        auth_required,
        generate_auth_token,
        get_authenticated_user,
        hash_password,
        serialize_user,
        verify_password,
    )
    from backend.modules import (
        CareGuideline,
        ContactMessage,
        DiseaseDiagnosis,
        Plant,
        Reminder,
        SavedPlant,
        ScannedPlant,
        User,
        db,
        utcnow,
    )
    from backend.plant_care import enrich_plant_care
    from backend.storage import (
        BUCKET_DIAGNOSES,
        BUCKET_IDENTIFICATIONS,
        BUCKET_PROFILES,
        delete_image,
        resolve_image_url,
        upload_image,
    )
except ImportError:
    from auth import (
        ALLOWED_ROLES,
        admin_required,
        auth_required,
        generate_auth_token,
        get_authenticated_user,
        hash_password,
        serialize_user,
        verify_password,
    )
    from modules import (
        CareGuideline,
        ContactMessage,
        DiseaseDiagnosis,
        Plant,
        Reminder,
        SavedPlant,
        ScannedPlant,
        User,
        db,
        utcnow,
    )
    from plant_care import enrich_plant_care
    from storage import (
        BUCKET_DIAGNOSES,
        BUCKET_IDENTIFICATIONS,
        BUCKET_PROFILES,
        delete_image,
        resolve_image_url,
        upload_image,
    )

api_bp = Blueprint("api", __name__, url_prefix="/api")

EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
ALLOWED_CARE_STATUSES = {"Healthy", "Water due today", "Needs attention"}


def upsert_plant_species(scientific_name, common_name=None, family=None, genus=None, description=None):
    """Find or create a Plant species record in the normalized catalog."""
    sci = (scientific_name or "").strip()
    if not sci:
        sci = (common_name or "Unknown species").strip() or "Unknown species"

    plant = Plant.query.filter_by(scientific_name=sci).first()
    if plant is None:
        plant = Plant(
            scientific_name=sci,
            common_name=(common_name or sci).strip(),
            family=family,
            genus=genus,
            description=description,
        )
        db.session.add(plant)
        db.session.flush()
    else:
        if common_name and not plant.common_name:
            plant.common_name = common_name
        if family and not plant.family:
            plant.family = family
        if genus and not plant.genus:
            plant.genus = genus
    return plant


def _serialize_saved_plant(entry):
    plant = entry.plant
    guideline = plant.care_guideline if plant else None
    ident_details = None
    if entry.identification_details:
        try:
            ident_details = json.loads(entry.identification_details)
        except ValueError:
            ident_details = None

    return {
        "id": entry.id,
        "plant_id": entry.plant_id,
        "scanned_plant_id": entry.scanned_plant_id,
        "common_name": entry.nickname or (plant.common_name if plant else None) or "Plant",
        "species_common_name": plant.common_name if plant else None,
        "scientific_name": plant.scientific_name if plant else "",
        "family": plant.family if plant else None,
        "genus": plant.genus if plant else None,
        "description": plant.description if plant else None,
        "confidence": entry.confidence,
        "identification_details": ident_details,
        "nickname": entry.nickname,
        "care_status": entry.care_status,
        "notes": entry.notes,
        "image_path": entry.image_path,
        "image_url": resolve_image_url(entry.image_path),
        "care_guideline": (
            {
                "watering_frequency": guideline.watering_frequency,
                "sunlight": guideline.sunlight,
                "soil_type": guideline.soil_type,
                "humidity": guideline.humidity,
                "temperature_range": guideline.temperature_range,
                "fertilizing_schedule": guideline.fertilizing_schedule,
                "notes": guideline.notes,
            }
            if guideline
            else None
        ),
        "created_at": entry.created_at.isoformat() if entry.created_at else None,
        "updated_at": entry.updated_at.isoformat() if entry.updated_at else None,
    }


def _serialize_disease(rec):
    preventive = []
    if rec.preventive_measures:
        try:
            preventive = json.loads(rec.preventive_measures)
        except ValueError:
            preventive = [rec.preventive_measures]
    return {
        "id": rec.id,
        "saved_plant_id": rec.saved_plant_id,
        "crop_name": rec.crop_name,
        "crop_health": rec.crop_health,
        "disease_name": rec.disease_name,
        "scientific_name": rec.scientific_name,
        "pathogen_type": rec.pathogen_type,
        "confidence": rec.confidence,
        "risk_level": rec.risk_level,
        "symptoms": rec.symptoms,
        "causes": rec.causes,
        "treatment_organic": rec.treatment_organic,
        "treatment_chemical": rec.treatment_chemical,
        "preventive_measures": preventive,
        "image_path": rec.image_path,
        "image_url": resolve_image_url(rec.image_path),
        "is_saved": bool(rec.is_saved),
        "saved_at": rec.saved_at.isoformat() if rec.saved_at else None,
        "diagnosed_at": rec.diagnosed_at.isoformat() if rec.diagnosed_at else None,
    }


def _classify_reminder_bucket(reminder, today):
    if reminder.status == "Completed":
        return "completed"
    if reminder.due_date < today:
        return "overdue"
    if reminder.due_date == today:
        return "today"
    return "upcoming"


def _serialize_reminder(reminder, today=None):
    ref_today = today or date.today()
    return {
        "id": reminder.id,
        "plant_name": reminder.plant_name,
        "reminder_type": reminder.reminder_type,
        "due_date": reminder.due_date.isoformat(),
        "status": reminder.status,
        "bucket": _classify_reminder_bucket(reminder, ref_today),
        "saved_plant_id": reminder.saved_plant_id,
        "completed_at": reminder.completed_at.isoformat() if reminder.completed_at else None,
        "email_sent": reminder.email_sent,
        "created_at": reminder.created_at.isoformat() if reminder.created_at else None,
    }


