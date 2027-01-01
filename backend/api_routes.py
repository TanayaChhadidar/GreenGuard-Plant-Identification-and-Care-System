"""Modular API routes for Auth, My Garden, Scans, Diagnoses, Reminders, Contact, and Admin."""

import json
import re
from datetime import date, datetime

from flask import Blueprint, current_app, g, jsonify, request
from flask_login import login_user, logout_user
from sqlalchemy.exc import IntegrityError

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
    from backend.credits import (
        get_next_monday_ist_utc,
        get_system_settings,
        record_admin_audit,
        serialize_credits,
        sync_user_weekly_credits_if_due,
    )
    from backend.modules import (
        Announcement,
        CareGuideline,
        ContactMessage,
        CreditTransaction,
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
    from credits import (
        get_next_monday_ist_utc,
        get_system_settings,
        record_admin_audit,
        serialize_credits,
        sync_user_weekly_credits_if_due,
    )
    from modules import (
        Announcement,
        CareGuideline,
        ContactMessage,
        CreditTransaction,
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


def _validate_phone(raw_phone):
    """Validate optional phone number; return ``(cleaned_or_none, error_message_or_none)``."""
    phone = str(raw_phone or "").strip()
    if not phone:
        return None, None
    digits = re.sub(r"[\s\-().+]", "", phone)
    if not re.fullmatch(r"\d{10,15}", digits) or len(phone) > 30:
        return None, "Please enter a valid phone number (10-15 digits)."
    return phone, None


def _parse_confidence(raw_value):
    """Parse an optional numeric confidence value safely."""
    if raw_value in (None, "", "null", "undefined"):
        return None
    try:
        return float(raw_value)
    except (TypeError, ValueError):
        return None


def _is_image_referenced_elsewhere(image_path, exclude_model=None, exclude_id=None):
    """Return True if another scan, saved plant, or diagnosis still references ``image_path``."""
    if not image_path:
        return False
    for model in (ScannedPlant, SavedPlant, DiseaseDiagnosis):
        query = model.query.filter_by(image_path=image_path)
        if exclude_model is model and exclude_id is not None:
            query = query.filter(model.id != exclude_id)
        if query.first() is not None:
            return True
    return False


def upsert_plant_species(scientific_name, common_name=None, family=None, genus=None, description=None):
    """Find or create a Plant species record in the normalized catalog."""
    sci = ((scientific_name or "").strip() or (common_name or "Unknown species").strip() or "Unknown species")[:255]
    clean_common = ((common_name or sci).strip() or sci)[:255]
    clean_family = (family or "").strip()[:255] or None
    clean_genus = (genus or "").strip()[:255] or None

    plant = Plant.query.filter_by(scientific_name=sci).first()
    if plant is None:
        plant = Plant(
            scientific_name=sci,
            common_name=clean_common,
            family=clean_family,
            genus=clean_genus,
            description=description,
        )
        db.session.add(plant)
        db.session.flush()
    else:
        if common_name and not plant.common_name:
            plant.common_name = clean_common
        if clean_family and not plant.family:
            plant.family = clean_family
        if clean_genus and not plant.genus:
            plant.genus = clean_genus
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


# -----------------------------
# AUTHENTICATION ROUTES
# -----------------------------


@api_bp.route("/auth/register", methods=["POST"])
def register_user():
    payload = request.get_json(silent=True) or {}
    name = str(payload.get("name") or "").strip()
    email = str(payload.get("email") or "").strip().lower()
    raw_phone = str(payload.get("phone") or "").strip()
    password = str(payload.get("password") or "")
    role = str(payload.get("role") or "user").strip().lower()

    if len(name) < 2:
        return jsonify({"error": "Name must be at least 2 characters."}), 400
    if not email or not EMAIL_RE.match(email):
        return jsonify({"error": "Please enter a valid email address."}), 400
    phone, phone_err = _validate_phone(raw_phone)
    if phone_err:
        return jsonify({"error": phone_err}), 400
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters."}), 400
    if role not in ALLOWED_ROLES:
        return jsonify({"error": "Invalid role selected."}), 400

    if User.query.filter_by(email=email).first():
        return jsonify({"error": "An account with this email is already registered."}), 409

    settings = get_system_settings()
    user = User(
        name=name[:100],
        email=email[:120],
        phone=phone,
        password=hash_password(password),
        role=role,
        account_status="active",
        credits_remaining=max(0, int(settings.default_weekly_credits)),
        bonus_credits=0,
        next_credit_reset_at=get_next_monday_ist_utc(),
        last_login_at=utcnow(),
    )
    db.session.add(user)
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify({"error": "An account with this email is already registered."}), 409

    login_user(user)
    token = generate_auth_token(user)
    return jsonify({
        "user": serialize_user(user),
        "credits": serialize_credits(user, settings),
        "token": token,
    }), 201


@api_bp.route("/auth/login", methods=["POST"])
def login_user_route():
    payload = request.get_json(silent=True) or {}
    email = str(payload.get("email") or "").strip().lower()
    password = str(payload.get("password") or "")
    requested_role = str(payload.get("role") or "").strip().lower()

    if not email or not password:
        return jsonify({"error": "Email and password are required."}), 400

    user = User.query.filter_by(email=email).first()
    if user is None or not verify_password(user.password, password):
        return jsonify({"error": "Invalid email or password."}), 401

    if (getattr(user, "account_status", None) or "active").lower() != "active":
        return jsonify({"error": "Your account is suspended. Please contact an administrator."}), 403

    if requested_role and (user.role or "").lower() != requested_role:
        return jsonify({"error": "Selected role does not match your account."}), 403

    settings = get_system_settings()
    sync_user_weekly_credits_if_due(user, settings=settings)
    user.last_login_at = utcnow()
    db.session.commit()

    login_user(user)
    token = generate_auth_token(user)
    avatar_url = resolve_image_url(user.profile_image_path)
    return jsonify({
        "user": serialize_user(user, profile_image_url=avatar_url),
        "credits": serialize_credits(user, settings),
        "token": token,
    }), 200


@api_bp.route("/auth/forgot-password", methods=["POST"])
def forgot_password_route():
    """Reset a user's password given their registered email and a new password."""
    payload = request.get_json(silent=True) or {}
    email = str(payload.get("email") or "").strip().lower()
    new_password = str(payload.get("new_password") or "")

    if not email or not EMAIL_RE.match(email):
        return jsonify({"error": "Please enter a valid email address."}), 400
    if len(new_password) < 6:
        return jsonify({"error": "New password must be at least 6 characters."}), 400

    user = User.query.filter_by(email=email).first()
    if user is None:
        return jsonify({"error": "No account found with that email address."}), 404

    user.password = hash_password(new_password)
    db.session.commit()
    return jsonify({"message": "Password updated successfully. You can now sign in."}), 200


@api_bp.route("/auth/logout", methods=["POST"])
def logout_user_route():
    logout_user()
    return jsonify({"message": "Signed out successfully."}), 200


@api_bp.route("/auth/me", methods=["GET"])
@auth_required
def get_me():
    user = g.current_user
    settings = get_system_settings()
    sync_user_weekly_credits_if_due(user, settings=settings)
    avatar_url = resolve_image_url(user.profile_image_path)
    return jsonify({
        "user": serialize_user(user, profile_image_url=avatar_url),
        "credits": serialize_credits(user, settings),
    }), 200


@api_bp.route("/credits", methods=["GET"])
@auth_required
def get_user_credits():
    """Return authenticated user's Identification Credits status and recent ledger."""
    user = g.current_user
    settings = get_system_settings()
    sync_user_weekly_credits_if_due(user, settings=settings)
    recent_txs = (
        CreditTransaction.query.filter_by(user_id=user.id)
        .order_by(CreditTransaction.created_at.desc(), CreditTransaction.id.desc())
        .limit(15)
        .all()
    )
    return jsonify({
        "credits": serialize_credits(user, settings),
        "transactions": [
            {
                "id": tx.id,
                "action": tx.action,
                "service": tx.service,
                "amount": tx.amount,
                "source_bucket": tx.source_bucket,
                "balance_after": tx.balance_after,
                "status": tx.status,
                "reason": tx.reason,
                "created_at": tx.created_at.isoformat() if tx.created_at else None,
            }
            for tx in recent_txs
        ],
    }), 200


@api_bp.route("/system/status", methods=["GET"])
def get_system_status():
    """Public endpoint returning maintenance flag and active system announcements."""
    settings = get_system_settings()
    active_announcements = (
        Announcement.query.filter_by(is_active=True)
        .order_by(Announcement.created_at.desc())
        .limit(5)
        .all()
    )
    return jsonify({
        "maintenance_mode": bool(settings.maintenance_mode),
        "maintenance_message": settings.maintenance_message,
        "default_weekly_credits": int(settings.default_weekly_credits),
        "announcements": [
            {
                "id": a.id,
                "title": a.title,
                "message": a.message,
                "level": a.level,
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
            for a in active_announcements
        ],
    }), 200


@api_bp.route("/auth/profile-image", methods=["POST"])
@auth_required
def upload_profile_image():
    file = request.files.get("profile_image") or request.files.get("image")
    if not file:
        return jsonify({"error": "No profile image provided."}), 400

    try:
        stored_path = upload_image(
            BUCKET_PROFILES,
            file.read(),
            file.mimetype,
            owner_id=g.current_user.id,
            local_root=current_app.static_folder,
        )
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:
        current_app.logger.exception("Profile image upload failed: %s", exc)
        return jsonify({"error": "Profile image upload failed. Please try again."}), 502

    old_path = g.current_user.profile_image_path
    g.current_user.profile_image_path = stored_path
    db.session.commit()
    if old_path and old_path != stored_path:
        delete_image(old_path, local_root=current_app.static_folder)

    return jsonify({
        "profile_image_path": stored_path,
        "profile_image_url": resolve_image_url(stored_path),
    }), 200


@api_bp.route("/auth/profile", methods=["PATCH"])
@auth_required
def update_profile_route():
    """Update the authenticated user's name and phone number."""
    payload = request.get_json(silent=True) or {}
    name = str(payload.get("name") or "").strip()
    phone, phone_err = _validate_phone(payload.get("phone"))

    if len(name) < 2:
        return jsonify({"error": "Name must be at least 2 characters."}), 400
    if phone_err:
        return jsonify({"error": phone_err}), 400

    g.current_user.name = name[:100]
    g.current_user.phone = phone
    db.session.commit()

    avatar_url = resolve_image_url(g.current_user.profile_image_path)
    return jsonify({"user": serialize_user(g.current_user, profile_image_url=avatar_url)}), 200


@api_bp.route("/auth/change-password", methods=["POST"])
@auth_required
def change_password_route():
    """Change the authenticated user's password after verifying current password."""
    payload = request.get_json(silent=True) or {}
    current_password = str(payload.get("current_password") or "")
    new_password = str(payload.get("new_password") or "")

    if not current_password or not new_password:
        return jsonify({"error": "Current and new passwords are required."}), 400
    if not verify_password(g.current_user.password, current_password):
        return jsonify({"error": "Current password is incorrect."}), 401
    if len(new_password) < 6:
        return jsonify({"error": "New password must be at least 6 characters."}), 400

    g.current_user.password = hash_password(new_password)
    db.session.commit()
    return jsonify({"message": "Password updated successfully."}), 200


# -----------------------------
# SCAN HISTORY & MY GARDEN
# -----------------------------


@api_bp.route("/scans", methods=["GET"])
@auth_required
def get_user_scans():
    scans = (
        ScannedPlant.query.filter_by(user_id=g.current_user.id)
        .order_by(ScannedPlant.identified_at.desc())
        .limit(50)
        .all()
    )
    return jsonify({
        "scans": [
            {
                "id": scan.id,
                "plant_id": scan.plant_id,
                "common_name": scan.common_name,
                "scientific_name": scan.scientific_name,
                "family": scan.family,
                "genus": scan.genus,
                "confidence": scan.confidence,
                "image_path": scan.image_path,
                "image_url": resolve_image_url(scan.image_path),
                "identified_at": scan.identified_at.isoformat() if scan.identified_at else None,
            }
            for scan in scans
        ]
    }), 200


@api_bp.route("/garden", methods=["GET"])
@auth_required
def get_garden():
    entries = (
        SavedPlant.query.filter_by(user_id=g.current_user.id)
        .order_by(SavedPlant.created_at.desc())
        .all()
    )
    return jsonify({"plants": [_serialize_saved_plant(entry) for entry in entries]}), 200


@api_bp.route("/garden", methods=["POST"])
@auth_required
def add_to_garden():
    if request.is_json:
        data = request.get_json(silent=True) or {}
        image_file = None
    else:
        data = request.form
        image_file = request.files.get("plant_image") or request.files.get("image")

    common_name = str(data.get("common_name") or "").strip()
    scientific_name = str(data.get("scientific_name") or "").strip()
    family = str(data.get("family") or "").strip() or None
    genus = str(data.get("genus") or "").strip() or None
    description = str(data.get("description") or "").strip() or None
    nickname = str(data.get("nickname") or "").strip() or None
    care_status = str(data.get("care_status") or "Healthy").strip() or "Healthy"
    notes = str(data.get("notes") or "").strip() or None
    image_path = str(data.get("image_path") or "").strip() or None

    confidence = _parse_confidence(data.get("confidence"))

    raw_scan_id = data.get("scanned_plant_id")
    scanned_plant_id = None
    if raw_scan_id not in (None, "", "null", "undefined"):
        try:
            scan_rec = db.session.get(ScannedPlant, int(raw_scan_id))
            if scan_rec and (scan_rec.user_id is None or scan_rec.user_id == g.current_user.id):
                scanned_plant_id = scan_rec.id
                if scan_rec.user_id is None:
                    scan_rec.user_id = g.current_user.id
                if not image_path and scan_rec.image_path:
                    image_path = scan_rec.image_path
                if confidence is None:
                    confidence = scan_rec.confidence
        except (TypeError, ValueError):
            scanned_plant_id = None

    raw_ident = data.get("identification_details")
    ident_json = None
    if isinstance(raw_ident, dict):
        ident_json = json.dumps(raw_ident)
    elif isinstance(raw_ident, str) and raw_ident.strip():
        ident_json = raw_ident.strip()

    if not scientific_name and not common_name:
        return jsonify({"error": "Plant scientific_name or common_name is required."}), 400
    if care_status not in ALLOWED_CARE_STATUSES:
        care_status = "Healthy"

    if scanned_plant_id is not None:
        existing_by_scan = SavedPlant.query.filter_by(
            user_id=g.current_user.id, scanned_plant_id=scanned_plant_id
        ).first()
        if existing_by_scan:
            return jsonify({
                "message": "This plant scan is already saved in your garden.",
                "plant": _serialize_saved_plant(existing_by_scan),
            }), 200

    if image_file:
        try:
            image_path = upload_image(
                BUCKET_IDENTIFICATIONS,
                image_file.read(),
                image_file.mimetype,
                owner_id=g.current_user.id,
                local_root=current_app.static_folder,
            )
        except ValueError as exc:
            return jsonify({"error": str(exc)}), 400
        except Exception as exc:
            return jsonify({"error": f"Image upload failed: {exc}"}), 502

    raw_append_id = data.get("append_to_id")
    if raw_append_id not in (None, "", "null", "undefined"):
        try:
            append_id = int(raw_append_id)
        except (TypeError, ValueError):
            return jsonify({"error": "Invalid append_to_id."}), 400

        existing = db.session.get(SavedPlant, append_id)
        if existing is None or existing.user_id != g.current_user.id:
            return jsonify({"error": "Existing plant card not found."}), 404

        if scanned_plant_id is not None:
            existing.scanned_plant_id = scanned_plant_id
        if confidence is not None:
            existing.confidence = confidence
        if ident_json is not None:
            existing.identification_details = ident_json
        if image_path:
            existing.image_path = image_path

        conf_note = f" ({confidence:.1f}% confidence)" if confidence is not None else ""
        append_note = f"Rescanned on {date.today().isoformat()}{conf_note}."
        if notes:
            append_note = f"{append_note} {notes}"
        existing.notes = f"{existing.notes}\n{append_note}".strip() if existing.notes else append_note

        db.session.commit()
        return jsonify({
            "message": "Appended scan to existing plant card.",
            "plant": _serialize_saved_plant(existing),
        }), 200

    plant = upsert_plant_species(
        scientific_name=scientific_name or common_name,
        common_name=common_name or scientific_name,
        family=family,
        genus=genus,
        description=description,
    )
    enrich_plant_care(plant, db_session=db.session, CareGuidelineModel=CareGuideline)

    entry = SavedPlant(
        user_id=g.current_user.id,
        plant_id=plant.id,
        scanned_plant_id=scanned_plant_id,
        nickname=nickname or common_name,
        care_status=care_status,
        confidence=confidence,
        identification_details=ident_json,
        notes=notes,
        image_path=image_path,
    )
    db.session.add(entry)
    db.session.commit()

    return jsonify({
        "message": "Plant saved to My Garden.",
        "plant": _serialize_saved_plant(entry),
    }), 201


@api_bp.route("/garden/<int:saved_id>", methods=["GET"])
@auth_required
def get_garden_plant_details(saved_id):
    entry = db.session.get(SavedPlant, saved_id)
    if entry is None or entry.user_id != g.current_user.id:
        return jsonify({"error": "Saved plant not found."}), 404

    if entry.plant and enrich_plant_care(
        entry.plant, db_session=db.session, CareGuidelineModel=CareGuideline
    ):
        db.session.commit()

    today = date.today()
    reminders = (
        Reminder.query.filter_by(user_id=g.current_user.id, saved_plant_id=entry.id)
        .order_by(Reminder.status.desc(), Reminder.due_date.asc())
        .all()
    )
    return jsonify({
        "plant": _serialize_saved_plant(entry),
        "reminders": [_serialize_reminder(rem, today=today) for rem in reminders],
    }), 200


@api_bp.route("/garden/<int:saved_id>", methods=["PATCH"])
@auth_required
def update_garden_plant(saved_id):
    entry = db.session.get(SavedPlant, saved_id)
    if entry is None or entry.user_id != g.current_user.id:
        return jsonify({"error": "Saved plant not found."}), 404

    payload = request.get_json(silent=True) or {}
    if "care_status" in payload:
        status_val = str(payload.get("care_status") or "").strip()
        if status_val not in ALLOWED_CARE_STATUSES:
            return jsonify({"error": "Invalid care_status value."}), 400
        entry.care_status = status_val
    if "nickname" in payload:
        entry.nickname = str(payload.get("nickname") or "").strip() or None
    if "notes" in payload:
        entry.notes = str(payload.get("notes") or "").strip() or None

    db.session.commit()
    return jsonify({"plant": _serialize_saved_plant(entry)}), 200


@api_bp.route("/garden/<int:saved_id>", methods=["DELETE"])
@auth_required
def delete_garden_plant(saved_id):
    entry = db.session.get(SavedPlant, saved_id)
    if entry is None or entry.user_id != g.current_user.id:
        return jsonify({"error": "Saved plant not found."}), 404

    Reminder.query.filter_by(
        user_id=g.current_user.id, saved_plant_id=entry.id
    ).delete(synchronize_session=False)

    db.session.delete(entry)
    db.session.commit()
    return jsonify({"message": "Plant removed from My Garden."}), 200


# -----------------------------
# CARE GUIDELINES
# -----------------------------


@api_bp.route("/care-guidelines/<int:plant_id>", methods=["GET"])
def get_care_guideline(plant_id):
    guideline = CareGuideline.query.filter_by(plant_id=plant_id).first()
    if guideline is None:
        return jsonify({"error": "Care guidelines not found for this plant."}), 404
    return jsonify({
        "plant_id": plant_id,
        "watering_frequency": guideline.watering_frequency,
        "sunlight": guideline.sunlight,
        "soil_type": guideline.soil_type,
        "humidity": guideline.humidity,
        "temperature_range": guideline.temperature_range,
        "fertilizing_schedule": guideline.fertilizing_schedule,
        "notes": guideline.notes,
    }), 200


@api_bp.route("/care-guidelines/<int:plant_id>", methods=["PUT"])
@auth_required
def upsert_care_guideline(plant_id):
    if (g.current_user.role or "").lower() not in {"botanist", "admin"}:
        return jsonify({"error": "Botanist or admin access required."}), 403

    plant = db.session.get(Plant, plant_id)
    if plant is None:
        return jsonify({"error": "Plant species not found."}), 404

    payload = request.get_json(silent=True) or {}
    guideline = CareGuideline.query.filter_by(plant_id=plant_id).first()
    if guideline is None:
        guideline = CareGuideline(plant_id=plant_id)
        db.session.add(guideline)

    for field in (
        "watering_frequency",
        "sunlight",
        "soil_type",
        "humidity",
        "temperature_range",
        "fertilizing_schedule",
        "notes",
    ):
        if field in payload:
            setattr(guideline, field, str(payload[field] or "").strip() or None)

    db.session.commit()
    return jsonify({"message": "Care guidelines saved.", "plant_id": plant_id}), 200


# -----------------------------
# DISEASE DIAGNOSIS HISTORY
# -----------------------------


@api_bp.route("/diagnoses", methods=["GET"])
@auth_required
def get_user_diagnoses():
    records = (
        DiseaseDiagnosis.query.filter_by(user_id=g.current_user.id)
        .order_by(DiseaseDiagnosis.diagnosed_at.desc())
        .limit(50)
        .all()
    )
    return jsonify({"diagnoses": [_serialize_disease(rec) for rec in records]}), 200


@api_bp.route("/diseases/saved", methods=["GET"])
@auth_required
def list_saved_diseases():
    records = (
        DiseaseDiagnosis.query.filter_by(user_id=g.current_user.id, is_saved=True)
        .order_by(DiseaseDiagnosis.saved_at.desc(), DiseaseDiagnosis.diagnosed_at.desc())
        .all()
    )
    return jsonify({"diseases": [_serialize_disease(rec) for rec in records]}), 200


@api_bp.route("/diseases/saved", methods=["POST"])
@auth_required
def save_disease_record():
    if request.is_json:
        data = request.get_json(silent=True) or {}
        image_file = None
    else:
        data = request.form
        image_file = request.files.get("plant_image") or request.files.get("image")

    raw_diag_id = data.get("diagnosis_id")
    if raw_diag_id not in (None, "", "null", "undefined"):
        try:
            diag_id_int = int(raw_diag_id)
        except (TypeError, ValueError):
            return jsonify({"error": "Invalid diagnosis_id."}), 400
        existing = db.session.get(DiseaseDiagnosis, diag_id_int)
        if existing is None or existing.user_id != g.current_user.id:
            return jsonify({"error": "Disease diagnosis not found."}), 404
        if existing.is_saved:
            return jsonify({
                "message": "Disease diagnosis is already saved.",
                "disease": _serialize_disease(existing),
            }), 200
        existing.is_saved = True
        existing.saved_at = utcnow()
        db.session.commit()
        return jsonify({
            "message": "Disease diagnosis saved.",
            "disease": _serialize_disease(existing),
        }), 201

    disease_name = str(data.get("disease_name") or "").strip()
    if not disease_name:
        return jsonify({"error": "disease_name is required."}), 400

    image_path = str(data.get("image_path") or "").strip() or None
    if image_file:
        try:
            image_path = upload_image(
                BUCKET_DIAGNOSES,
                image_file.read(),
                image_file.mimetype,
                owner_id=g.current_user.id,
                local_root=current_app.static_folder,
            )
        except ValueError as exc:
            return jsonify({"error": str(exc)}), 400
        except Exception as exc:
            current_app.logger.exception("Disease image upload failed: %s", exc)
            return jsonify({"error": "Image upload failed. Please try again."}), 502

    confidence = _parse_confidence(data.get("confidence"))

    preventive = data.get("preventive_measures")
    if isinstance(preventive, list):
        preventive_json = json.dumps(preventive)
    elif isinstance(preventive, str) and preventive.strip():
        preventive_json = preventive.strip()
    else:
        preventive_json = json.dumps([])

    record = DiseaseDiagnosis(
        user_id=g.current_user.id,
        crop_name=(str(data.get("crop_name") or "").strip()[:150]) or None,
        crop_health=(str(data.get("crop_health") or "unknown").strip()[:30]) or "unknown",
        disease_name=disease_name[:255],
        scientific_name=(str(data.get("scientific_name") or "").strip()[:255]) or None,
        pathogen_type=(str(data.get("pathogen_type") or "").strip()[:100]) or None,
        confidence=confidence,
        risk_level=(str(data.get("risk_level") or "").strip()[:30]) or None,
        symptoms=str(data.get("symptoms") or "").strip() or None,
        causes=str(data.get("causes") or "").strip() or None,
        treatment_organic=str(data.get("treatment_organic") or "").strip() or None,
        treatment_chemical=str(data.get("treatment_chemical") or "").strip() or None,
        preventive_measures=preventive_json,
        image_path=image_path,
        is_saved=True,
        saved_at=utcnow(),
    )
    db.session.add(record)
    db.session.commit()

    return jsonify({
        "message": "Disease diagnosis saved.",
        "disease": _serialize_disease(record),
    }), 201


@api_bp.route("/diseases/saved/<int:diag_id>", methods=["GET"])
@auth_required
def get_saved_disease_detail(diag_id):
    record = db.session.get(DiseaseDiagnosis, diag_id)
    if record is None or record.user_id != g.current_user.id or not record.is_saved:
        return jsonify({"error": "Saved disease record not found."}), 404
    return jsonify({"disease": _serialize_disease(record)}), 200


@api_bp.route("/diseases/saved/<int:diag_id>", methods=["DELETE"])
@auth_required
def delete_saved_disease(diag_id):
    record = db.session.get(DiseaseDiagnosis, diag_id)
    if record is None or record.user_id != g.current_user.id or not record.is_saved:
        return jsonify({"error": "Saved disease record not found."}), 404

    record.is_saved = False
    record.saved_at = None
    db.session.commit()
    return jsonify({"message": "Saved disease removed."}), 200


# -----------------------------
# REMINDERS CRUD
# -----------------------------


@api_bp.route("/reminders", methods=["GET"])
@auth_required
def list_reminders():
    today = date.today()
    status_filter = request.args.get("status")
    query = Reminder.query.filter_by(user_id=g.current_user.id)
    if status_filter in {"Pending", "Completed"}:
        query = query.filter_by(status=status_filter)

    reminders = query.order_by(Reminder.due_date.asc(), Reminder.id.asc()).all()
    serialized = [_serialize_reminder(rem, today=today) for rem in reminders]

    summary = {"overdue": 0, "today": 0, "upcoming": 0, "completed": 0}
    for item in serialized:
        summary[item["bucket"]] = summary.get(item["bucket"], 0) + 1

    return jsonify({"reminders": serialized, "summary": summary}), 200


@api_bp.route("/reminders", methods=["POST"])
@auth_required
def create_reminder():
    payload = request.get_json(silent=True) or {}
    reminder_type = str(payload.get("reminder_type") or "").strip()
    raw_due_date = str(payload.get("due_date") or "").strip()
    saved_plant_id = payload.get("saved_plant_id")

    if saved_plant_id in (None, "", "null", "undefined"):
        return jsonify({"error": "Please select a plant saved in My Garden."}), 400
    try:
        saved_entry = db.session.get(SavedPlant, int(saved_plant_id))
    except (TypeError, ValueError):
        saved_entry = None

    if saved_entry is None or saved_entry.user_id != g.current_user.id:
        return jsonify({"error": "Selected plant was not found in your garden."}), 404

    if not reminder_type:
        return jsonify({"error": "Care task / reminder type is required."}), 400

    try:
        parsed_due_date = datetime.strptime(raw_due_date, "%Y-%m-%d").date()
    except ValueError:
        return jsonify({"error": "Due date must be in YYYY-MM-DD format."}), 400

    plant_obj = saved_entry.plant
    derived_name = (
        saved_entry.nickname
        or (plant_obj.common_name if plant_obj else None)
        or (plant_obj.scientific_name if plant_obj else None)
        or "Saved Plant"
    )

    reminder = Reminder(
        user_id=g.current_user.id,
        saved_plant_id=saved_entry.id,
        plant_name=derived_name[:100],
        reminder_type=reminder_type[:50],
        due_date=parsed_due_date,
        status="Pending",
    )
    db.session.add(reminder)
    db.session.commit()

    return jsonify({"reminder": _serialize_reminder(reminder)}), 201


@api_bp.route("/reminders/<int:reminder_id>", methods=["PATCH"])
@auth_required
def update_reminder(reminder_id):
    reminder = db.session.get(Reminder, reminder_id)
    if reminder is None or reminder.user_id != g.current_user.id:
        return jsonify({"error": "Reminder not found."}), 404

    payload = request.get_json(silent=True) or {}
    if "saved_plant_id" in payload and payload.get("saved_plant_id") not in (None, "", "null"):
        try:
            saved_entry = db.session.get(SavedPlant, int(payload.get("saved_plant_id")))
        except (TypeError, ValueError):
            saved_entry = None
        if saved_entry is None or saved_entry.user_id != g.current_user.id:
            return jsonify({"error": "Selected plant was not found in your garden."}), 404
        plant_obj = saved_entry.plant
        reminder.saved_plant_id = saved_entry.id
        reminder.plant_name = (
            saved_entry.nickname
            or (plant_obj.common_name if plant_obj else None)
            or (plant_obj.scientific_name if plant_obj else None)
            or reminder.plant_name
        )[:100]
    if "reminder_type" in payload:
        type_val = str(payload.get("reminder_type") or "").strip()
        if not type_val:
            return jsonify({"error": "Reminder type cannot be empty."}), 400
        reminder.reminder_type = type_val[:50]
    if "due_date" in payload:
        try:
            reminder.due_date = datetime.strptime(
                str(payload.get("due_date") or "").strip(), "%Y-%m-%d"
            ).date()
        except ValueError:
            return jsonify({"error": "Due date must be in YYYY-MM-DD format."}), 400
    if "status" in payload:
        new_status = str(payload.get("status") or "").strip()
        if new_status not in {"Pending", "Completed"}:
            return jsonify({"error": "Status must be 'Pending' or 'Completed'."}), 400
        reminder.status = new_status
        reminder.completed_at = utcnow() if new_status == "Completed" else None

    db.session.commit()
    return jsonify({"reminder": _serialize_reminder(reminder)}), 200


@api_bp.route("/reminders/<int:reminder_id>", methods=["DELETE"])
@auth_required
def delete_reminder(reminder_id):
    reminder = db.session.get(Reminder, reminder_id)
    if reminder is None or reminder.user_id != g.current_user.id:
        return jsonify({"error": "Reminder not found."}), 404

    db.session.delete(reminder)
    db.session.commit()
    return jsonify({"message": "Reminder deleted."}), 200


# -----------------------------
# CONTACT MESSAGES
# -----------------------------


@api_bp.route("/contact", methods=["POST"])
def submit_contact_message():
    payload = request.get_json(silent=True) or {}
    name = str(payload.get("name") or "").strip()
    email = str(payload.get("email") or "").strip().lower()
    topic = str(payload.get("topic") or "General").strip()
    message = str(payload.get("message") or "").strip()

    if not name:
        return jsonify({"error": "Please enter your name."}), 400
    if not email or not EMAIL_RE.match(email):
        return jsonify({"error": "Please enter a valid email address."}), 400
    if len(message) < 5:
        return jsonify({"error": "Please write a message of at least 5 characters."}), 400

    current = get_authenticated_user()
    record = ContactMessage(
        user_id=current.id if current else None,
        name=name[:100],
        email=email[:120],
        topic=topic[:80],
        message=message,
    )
    db.session.add(record)
    db.session.commit()

    return jsonify({"message": "Inquiry received.", "id": record.id}), 201


# -----------------------------
# ADMIN DASHBOARD ROUTES
# -----------------------------


@api_bp.route("/admin/overview", methods=["GET"])
@admin_required
def admin_overview():
    users = User.query.order_by(User.created_at.desc()).limit(50).all()
    scans = ScannedPlant.query.order_by(ScannedPlant.identified_at.desc()).limit(30).all()
    reminders = Reminder.query.order_by(Reminder.created_at.desc()).limit(30).all()
    diagnoses = DiseaseDiagnosis.query.order_by(DiseaseDiagnosis.diagnosed_at.desc()).limit(30).all()
    messages = ContactMessage.query.order_by(ContactMessage.created_at.desc()).limit(30).all()

    return jsonify({
        "counts": {
            "users": User.query.count(),
            "admin_users": User.query.filter_by(role="admin").count(),
            "scanned_plants": ScannedPlant.query.count(),
            "saved_plants": SavedPlant.query.count(),
            "reminders": Reminder.query.count(),
            "diagnoses": DiseaseDiagnosis.query.count(),
            "contact_messages": ContactMessage.query.count(),
        },
        "users": [serialize_user(u) for u in users],
        "scanned_plants": [
            {
                "id": s.id,
                "user_id": s.user_id,
                "common_name": s.common_name,
                "scientific_name": s.scientific_name,
                "confidence": s.confidence,
                "image_url": resolve_image_url(s.image_path),
                "identified_at": s.identified_at.isoformat() if s.identified_at else None,
            }
            for s in scans
        ],
        "reminders": [
            {
                "id": r.id,
                "user_id": r.user_id,
                "plant_name": r.plant_name,
                "reminder_type": r.reminder_type,
                "due_date": r.due_date.isoformat(),
                "status": r.status,
            }
            for r in reminders
        ],
        "diagnoses": [
            {
                "id": d.id,
                "user_id": d.user_id,
                "crop_name": d.crop_name,
                "crop_health": d.crop_health,
                "disease_name": d.disease_name,
                "confidence": d.confidence,
                "image_url": resolve_image_url(d.image_path),
                "diagnosed_at": d.diagnosed_at.isoformat() if d.diagnosed_at else None,
            }
            for d in diagnoses
        ],
        "contact_messages": [
            {
                "id": m.id,
                "name": m.name,
                "email": m.email,
                "topic": m.topic,
                "message": m.message,
                "status": m.status,
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in messages
        ],
    }), 200


@api_bp.route("/admin/records/<string:record_type>/<int:record_id>", methods=["DELETE"])
@admin_required
def admin_delete_record(record_type, record_id):
    model_map = {
        "user": User,
        "scanned_plant": ScannedPlant,
        "saved_plant": SavedPlant,
        "reminder": Reminder,
        "diagnosis": DiseaseDiagnosis,
        "contact_message": ContactMessage,
    }
    model = model_map.get(record_type)
    if model is None:
        return jsonify({"error": "Invalid record type."}), 400

    if record_type == "user" and record_id == g.current_user.id:
        return jsonify({"error": "You cannot delete your own active admin account."}), 400

    record = db.session.get(model, record_id)
    if record is None:
        return jsonify({"error": "Record not found."}), 404

    candidate_image = getattr(record, "image_path", None)
    should_delete_image = bool(
        candidate_image
        and not _is_image_referenced_elsewhere(
            candidate_image, exclude_model=model, exclude_id=record_id
        )
    )

    db.session.delete(record)
    record_admin_audit(
        admin_id=g.current_user.id,
        action=f"record.delete.{record_type}",
        target_type=record_type,
        target_id=record_id,
        commit=False,
    )
    db.session.commit()
    if should_delete_image:
        delete_image(candidate_image, local_root=current_app.static_folder)
    return jsonify({"message": f"Deleted {record_type} #{record_id}."}), 200
