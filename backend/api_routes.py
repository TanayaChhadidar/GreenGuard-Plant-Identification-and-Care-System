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


# -----------------------------
# AUTHENTICATION ROUTES
# -----------------------------


@api_bp.route("/auth/register", methods=["POST"])
def register_user():
    payload = request.get_json(silent=True) or {}
    name = str(payload.get("name") or "").strip()
    email = str(payload.get("email") or "").strip().lower()
    password = str(payload.get("password") or "")
    role = str(payload.get("role") or "user").strip().lower()

    if len(name) < 2:
        return jsonify({"error": "Name must be at least 2 characters."}), 400
    if not email or not EMAIL_RE.match(email):
        return jsonify({"error": "Please enter a valid email address."}), 400
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters."}), 400
    if role not in ALLOWED_ROLES:
        return jsonify({"error": "Invalid role selected."}), 400

    if User.query.filter_by(email=email).first():
        return jsonify({"error": "An account with this email is already registered."}), 409

    user = User(
        name=name,
        email=email,
        password=hash_password(password),
        role=role,
        last_login_at=utcnow(),
    )
    db.session.add(user)
    db.session.commit()

    login_user(user)
    token = generate_auth_token(user)
    return jsonify({
        "user": serialize_user(user),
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

    if requested_role and (user.role or "").lower() != requested_role:
        return jsonify({"error": "Selected role does not match your account."}), 403

    user.last_login_at = utcnow()
    db.session.commit()

    login_user(user)
    token = generate_auth_token(user)
    avatar_url = resolve_image_url(user.profile_image_path)
    return jsonify({
        "user": serialize_user(user, profile_image_url=avatar_url),
        "token": token,
    }), 200


@api_bp.route("/auth/logout", methods=["POST"])
def logout_user_route():
    logout_user()
    return jsonify({"message": "Signed out successfully."}), 200


@api_bp.route("/auth/me", methods=["GET"])
@auth_required
def get_me():
    user = g.current_user
    avatar_url = resolve_image_url(user.profile_image_path)
    return jsonify({"user": serialize_user(user, profile_image_url=avatar_url)}), 200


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
        return jsonify({"error": f"Profile image upload failed: {exc}"}), 502

    old_path = g.current_user.profile_image_path
    g.current_user.profile_image_path = stored_path
    db.session.commit()
    if old_path and old_path != stored_path:
        delete_image(old_path, local_root=current_app.static_folder)

    return jsonify({
        "profile_image_path": stored_path,
        "profile_image_url": resolve_image_url(stored_path),
    }), 200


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

    raw_confidence = data.get("confidence")
    try:
        confidence = (
            float(raw_confidence)
            if raw_confidence not in (None, "", "null", "undefined")
            else None
        )
    except (TypeError, ValueError):
        confidence = None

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


