"""Administrative API routes for Analytics, Credits, Catalog, Telemetry, Feedback, Settings, and CSV Exports."""

import csv
import io
from collections import Counter
from datetime import timedelta, timezone

from flask import Blueprint, Response, current_app, g, jsonify, request
from sqlalchemy import func

try:
    from backend.auth import admin_required, serialize_user
    from backend.credits import (
        IST_TZ,
        adjust_user_credits,
        get_effective_weekly_limit,
        get_system_settings,
        record_admin_audit,
        reset_all_users_weekly_credits,
        serialize_credits,
        sync_user_weekly_credits_if_due,
    )
    from backend.modules import (
        AdminAuditLog,
        Announcement,
        ApiUsageLog,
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
    from backend.storage import delete_image, resolve_image_url
except ImportError:
    from auth import admin_required, serialize_user
    from credits import (
        IST_TZ,
        adjust_user_credits,
        get_effective_weekly_limit,
        get_system_settings,
        record_admin_audit,
        reset_all_users_weekly_credits,
        serialize_credits,
        sync_user_weekly_credits_if_due,
    )
    from modules import (
        AdminAuditLog,
        Announcement,
        ApiUsageLog,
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
    from storage import delete_image, resolve_image_url

admin_bp = Blueprint("admin_api", __name__, url_prefix="/api/admin")

ALLOWED_ACCOUNT_STATUSES = {"active", "suspended"}
ALLOWED_FEEDBACK_STATUSES = {"New", "In Progress", "Resolved"}
ALLOWED_ANNOUNCEMENT_LEVELS = {"info", "warning", "maintenance"}


def _sanitize_csv_cell(value):
    """Prevent CSV formula injection by prefixing risky leading characters."""
    if value is None:
        return ""
    text_val = str(value)
    if text_val and text_val[0] in {"=", "+", "-", "@", "\t", "\r"}:
        return "'" + text_val
    return text_val


def _parse_bool(value, default=False):
    """Safely parse JSON/form booleans so strings like 'false' evaluate to False."""
    if isinstance(value, bool):
        return value
    if value is None:
        return default
    if isinstance(value, (int, float)):
        return bool(value)
    text_val = str(value).strip().lower()
    if text_val in {"true", "1", "yes", "on"}:
        return True
    if text_val in {"false", "0", "no", "off", ""}:
        return False
    return default


def _serialize_transaction(tx, user_map=None):
    user_obj = user_map.get(tx.user_id) if user_map else tx.user
    admin_obj = user_map.get(tx.admin_id) if (user_map and tx.admin_id) else tx.admin
    return {
        "id": tx.id,
        "user_id": tx.user_id,
        "user_name": user_obj.name if user_obj else None,
        "user_email": user_obj.email if user_obj else None,
        "admin_id": tx.admin_id,
        "admin_email": admin_obj.email if admin_obj else None,
        "action": tx.action,
        "service": tx.service,
        "amount": tx.amount,
        "source_bucket": tx.source_bucket,
        "balance_after": tx.balance_after,
        "status": tx.status,
        "reason": tx.reason,
        "created_at": tx.created_at.isoformat() if tx.created_at else None,
    }


def _serialize_announcement(ann):
    return {
        "id": ann.id,
        "title": ann.title,
        "message": ann.message,
        "level": ann.level,
        "is_active": bool(ann.is_active),
        "created_by": ann.created_by,
        "created_at": ann.created_at.isoformat() if ann.created_at else None,
        "updated_at": ann.updated_at.isoformat() if ann.updated_at else None,
    }


# -----------------------------
# DASHBOARD ANALYTICS
# -----------------------------


@admin_bp.route("/analytics", methods=["GET"])
@admin_required
def get_admin_analytics():
    """Return dynamic KPIs and chart series across users, credits, API calls, and species."""
    total_users = User.query.count()
    suspended_users = User.query.filter_by(account_status="suspended").count()
    active_users = max(0, total_users - suspended_users)

    identifications = ScannedPlant.query.count()
    diagnoses = DiseaseDiagnosis.query.count()
    saved_plants = SavedPlant.query.count()
    saved_diseases = DiseaseDiagnosis.query.filter_by(is_saved=True).count()
    active_reminders = Reminder.query.filter_by(status="Pending").count()
    completed_reminders = Reminder.query.filter_by(status="Completed").count()

    total_api = ApiUsageLog.query.count()
    successful_api = ApiUsageLog.query.filter_by(success=True).count()
    failed_api = max(0, total_api - successful_api)

    plantnet_ok = ApiUsageLog.query.filter_by(provider="plantnet", success=True).count()
    plantnet_fail = ApiUsageLog.query.filter_by(provider="plantnet", success=False).count()
    kindwise_ok = ApiUsageLog.query.filter_by(provider="kindwise", success=True).count()
    kindwise_fail = ApiUsageLog.query.filter_by(provider="kindwise", success=False).count()

    # Weekly credit consumption (last 7 days in IST, counting committed deductions)
    now_ist = utcnow().astimezone(IST_TZ)
    day_buckets = []
    bucket_map = {}
    for offset in range(6, -1, -1):
        d = (now_ist - timedelta(days=offset)).date()
        entry = {"date": d.isoformat(), "label": d.strftime("%a"), "used": 0}
        day_buckets.append(entry)
        bucket_map[d.isoformat()] = entry

    window_start_utc = (now_ist - timedelta(days=6)).replace(
        hour=0, minute=0, second=0, microsecond=0
    ).astimezone(timezone.utc)

    deduction_txs = CreditTransaction.query.filter(
        CreditTransaction.status == "committed",
        CreditTransaction.created_at >= window_start_utc,
    ).all()
    weekly_used_total = 0
    for tx in deduction_txs:
        tx_dt = tx.created_at
        if tx_dt.tzinfo is None:
            tx_dt = tx_dt.replace(tzinfo=timezone.utc)
        day_key = tx_dt.astimezone(IST_TZ).date().isoformat()
        qty = abs(int(tx.amount or 0))
        weekly_used_total += qty
        if day_key in bucket_map:
            bucket_map[day_key]["used"] += qty

    species_rows = (
        db.session.query(
            ScannedPlant.scientific_name,
            func.max(ScannedPlant.common_name).label("common_name"),
            func.count(ScannedPlant.id).label("scan_count"),
        )
        .group_by(ScannedPlant.scientific_name)
        .order_by(func.count(ScannedPlant.id).desc())
        .limit(8)
        .all()
    )

    top_species = [
        {
            "scientific_name": r[0],
            "common_name": r[1] or r[0],
            "count": int(r[2]),
        }
        for r in species_rows
    ]

    return jsonify({
        "users": {
            "total": total_users,
            "active": active_users,
            "suspended": suspended_users,
            "admins": User.query.filter_by(role="admin").count(),
        },
        "activity": {
            "identifications": identifications,
            "diagnoses": diagnoses,
            "saved_plants": saved_plants,
            "saved_diseases": saved_diseases,
            "reminders_active": active_reminders,
            "reminders_completed": completed_reminders,
        },
        "api_requests": {
            "total": total_api,
            "successful": successful_api,
            "failed": failed_api,
            "by_provider": {
                "plantnet": {"successful": plantnet_ok, "failed": plantnet_fail},
                "kindwise": {"successful": kindwise_ok, "failed": kindwise_fail},
            },
        },
        "weekly_credits": {
            "used_last_7_days": weekly_used_total,
            "daily": day_buckets,
        },
        "top_species": top_species,
    }), 200


# -----------------------------
# ADMIN CREDIT & USER MANAGEMENT
# -----------------------------


@admin_bp.route("/credits", methods=["GET"])
@admin_required
def admin_list_credits():
    """List users with their Identification Credits, search/status filters, and transaction log."""
    settings = get_system_settings()
    q = (request.args.get("q") or "").strip().lower()
    filter_mode = (request.args.get("filter") or "all").strip().lower()

    users = User.query.order_by(User.id.asc()).all()
    user_map = {u.id: u for u in users}

    serialized_users = []
    for u in users:
        sync_user_weekly_credits_if_due(u, settings=settings)
        credits_data = serialize_credits(u, settings)
        rem = credits_data["remaining"]
        status = credits_data["account_status"]

        if q and q not in (u.name or "").lower() and q not in (u.email or "").lower():
            continue
        if filter_mode == "low" and not (0 < rem <= 2):
            continue
        if filter_mode == "exhausted" and rem != 0:
            continue
        if filter_mode == "suspended" and status != "suspended":
            continue

        row = serialize_user(u)
        row["credits"] = credits_data
        serialized_users.append(row)

    txs = (
        CreditTransaction.query.order_by(
            CreditTransaction.created_at.desc(), CreditTransaction.id.desc()
        )
        .limit(100)
        .all()
    )

    return jsonify({
        "default_weekly_credits": int(settings.default_weekly_credits),
        "users": serialized_users,
        "transactions": [_serialize_transaction(tx, user_map) for tx in txs],
    }), 200


@admin_bp.route("/credits/<int:user_id>/adjust", methods=["POST"])
@admin_required
def admin_adjust_credits(user_id):
    """Increase, decrease, grant temporary bonus, or reset a user's Identification Credits."""
    user = db.session.get(User, user_id)
    if user is None:
        return jsonify({"error": "User not found."}), 404

    payload = request.get_json(silent=True) or {}
    operation = payload.get("operation")
    amount = payload.get("amount")
    reason = payload.get("reason")

    try:
        tx = adjust_user_credits(user, g.current_user.id, operation, amount, reason)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    settings = get_system_settings()
    return jsonify({
        "message": "Identification Credits updated successfully.",
        "user": serialize_user(user),
        "credits": serialize_credits(user, settings),
        "transaction": _serialize_transaction(tx),
    }), 200


@admin_bp.route("/credits/<int:user_id>/limit", methods=["PATCH"])
@admin_required
def admin_update_user_limit(user_id):
    """Set or clear a user's custom weekly Identification Credit limit."""
    user = db.session.get(User, user_id)
    if user is None:
        return jsonify({"error": "User not found."}), 404

    payload = request.get_json(silent=True) or {}
    raw_limit = payload.get("weekly_credit_limit")
    reason = str(payload.get("reason") or "Admin updated weekly credit limit").strip()

    if raw_limit in (None, "", "default"):
        new_limit = None
    else:
        try:
            new_limit = int(raw_limit)
        except (TypeError, ValueError):
            return jsonify({"error": "Weekly credit limit must be a non-negative integer."}), 400
        if new_limit < 0:
            return jsonify({"error": "Weekly credit limit cannot be negative."}), 400

    prev_limit = user.weekly_credit_limit
    user.weekly_credit_limit = new_limit
    settings = get_system_settings()
    assigned = get_effective_weekly_limit(user, settings)

    if payload.get("apply_immediately"):
        user.credits_remaining = assigned

    total_bal = max(0, int(user.credits_remaining or 0)) + max(0, int(user.bonus_credits or 0))
    db.session.add(
        CreditTransaction(
            user_id=user.id,
            admin_id=g.current_user.id,
            action="limit_update",
            service="admin",
            amount=0,
            source_bucket="base",
            balance_after=total_bal,
            status="completed",
            reason=f"{reason} (assigned limit -> {assigned})",
        )
    )
    record_admin_audit(
        admin_id=g.current_user.id,
        action="credits.limit_update",
        target_type="user",
        target_id=user.id,
        details={"previous_limit": prev_limit, "new_limit": new_limit, "reason": reason},
        commit=False,
    )
    db.session.commit()

    return jsonify({
        "message": "Weekly Identification Credit limit updated.",
        "user": serialize_user(user),
        "credits": serialize_credits(user, settings),
    }), 200


@admin_bp.route("/credits/reset-all", methods=["POST"])
@admin_required
def admin_reset_all_credits():
    """Run an immediate weekly reset across all users (expires bonus and unused credits)."""
    payload = request.get_json(silent=True) or {}
    reason = str(payload.get("reason") or "Admin-triggered weekly credit reset").strip()
    count = reset_all_users_weekly_credits(admin_id=g.current_user.id, reason=reason)
    return jsonify({
        "message": f"Reset Identification Credits for {count} user(s).",
        "users_reset": count,
    }), 200


@admin_bp.route("/users/<int:user_id>/status", methods=["PATCH"])
@admin_required
def admin_update_user_status(user_id):
    """Activate or suspend a user account."""
    if user_id == g.current_user.id:
        return jsonify({"error": "You cannot suspend your own active admin account."}), 400

    user = db.session.get(User, user_id)
    if user is None:
        return jsonify({"error": "User not found."}), 404

    payload = request.get_json(silent=True) or {}
    new_status = str(payload.get("account_status") or "").strip().lower()
    reason = str(payload.get("reason") or "").strip()

    if new_status not in ALLOWED_ACCOUNT_STATUSES:
        return jsonify({"error": "account_status must be 'active' or 'suspended'."}), 400

    prev_status = user.account_status
    user.account_status = new_status
    record_admin_audit(
        admin_id=g.current_user.id,
        action=f"user.{new_status}",
        target_type="user",
        target_id=user.id,
        details={"previous_status": prev_status, "new_status": new_status, "reason": reason},
        commit=False,
    )
    db.session.commit()

    return jsonify({
        "message": f"User account is now {new_status}.",
        "user": serialize_user(user),
    }), 200


# -----------------------------
# HISTORY, CATALOG, TELEMETRY, FEEDBACK
# -----------------------------


@admin_bp.route("/history", methods=["GET"])
@admin_required
def admin_history():
    """Return full identification and disease diagnosis history with user metadata."""
    users = {u.id: u for u in User.query.all()}
    scans = ScannedPlant.query.order_by(ScannedPlant.identified_at.desc()).limit(100).all()
    diagnoses = DiseaseDiagnosis.query.order_by(DiseaseDiagnosis.diagnosed_at.desc()).limit(100).all()

    return jsonify({
        "scans": [
            {
                "id": s.id,
                "user_id": s.user_id,
                "user_email": users[s.user_id].email if s.user_id in users else "Guest",
                "common_name": s.common_name,
                "scientific_name": s.scientific_name,
                "family": s.family,
                "confidence": s.confidence,
                "image_url": resolve_image_url(s.image_path),
                "identified_at": s.identified_at.isoformat() if s.identified_at else None,
            }
            for s in scans
        ],
        "diagnoses": [
            {
                "id": d.id,
                "user_id": d.user_id,
                "user_email": users[d.user_id].email if d.user_id in users else "Guest",
                "crop_name": d.crop_name,
                "crop_health": d.crop_health,
                "disease_name": d.disease_name,
                "pathogen_type": d.pathogen_type,
                "risk_level": d.risk_level,
                "confidence": d.confidence,
                "is_saved": bool(d.is_saved),
                "image_url": resolve_image_url(d.image_path),
                "diagnosed_at": d.diagnosed_at.isoformat() if d.diagnosed_at else None,
            }
            for d in diagnoses
        ],
    }), 200


@admin_bp.route("/plants", methods=["GET", "POST"])
@admin_required
def admin_plants_collection():
    """List or create Plant species and their CareGuideline entries."""
    if request.method == "GET":
        plants = Plant.query.order_by(Plant.scientific_name.asc()).limit(150).all()
        return jsonify({
            "plants": [
                {
                    "id": p.id,
                    "scientific_name": p.scientific_name,
                    "common_name": p.common_name,
                    "family": p.family,
                    "genus": p.genus,
                    "description": p.description,
                    "care_guideline": (
                        {
                            "watering_frequency": p.care_guideline.watering_frequency,
                            "sunlight": p.care_guideline.sunlight,
                            "soil_type": p.care_guideline.soil_type,
                            "humidity": p.care_guideline.humidity,
                            "temperature_range": p.care_guideline.temperature_range,
                            "fertilizing_schedule": p.care_guideline.fertilizing_schedule,
                            "notes": p.care_guideline.notes,
                        }
                        if p.care_guideline
                        else None
                    ),
                }
                for p in plants
            ]
        }), 200

    payload = request.get_json(silent=True) or {}
    sci = str(payload.get("scientific_name") or "").strip()
    if not sci:
        return jsonify({"error": "scientific_name is required."}), 400
    if Plant.query.filter_by(scientific_name=sci).first():
        return jsonify({"error": "A plant species with this scientific name already exists."}), 409

    plant = Plant(
        scientific_name=sci,
        common_name=str(payload.get("common_name") or sci).strip(),
        family=str(payload.get("family") or "").strip() or None,
        genus=str(payload.get("genus") or "").strip() or None,
        description=str(payload.get("description") or "").strip() or None,
    )
    db.session.add(plant)
    db.session.flush()
    record_admin_audit(
        admin_id=g.current_user.id,
        action="plant.create",
        target_type="plant",
        target_id=plant.id,
        details={"scientific_name": plant.scientific_name},
        commit=False,
    )
    db.session.commit()
    return jsonify({
        "plant": {
            "id": plant.id,
            "scientific_name": plant.scientific_name,
            "common_name": plant.common_name,
            "family": plant.family,
            "genus": plant.genus,
            "description": plant.description,
        }
    }), 201


@admin_bp.route("/plants/<int:plant_id>", methods=["PATCH", "DELETE"])
@admin_required
def admin_plant_detail(plant_id):
    """Update or delete a plant species record."""
    plant = db.session.get(Plant, plant_id)
    if plant is None:
        return jsonify({"error": "Plant species not found."}), 404

    if request.method == "DELETE":
        if SavedPlant.query.filter_by(plant_id=plant_id).first():
            return jsonify({
                "error": "Cannot delete species referenced by saved user garden plants."
            }), 409
        sci = plant.scientific_name
        db.session.delete(plant)
        record_admin_audit(
            admin_id=g.current_user.id,
            action="plant.delete",
            target_type="plant",
            target_id=plant_id,
            details={"scientific_name": sci},
            commit=False,
        )
        db.session.commit()
        return jsonify({"message": "Plant species deleted."}), 200

    payload = request.get_json(silent=True) or {}
    for field in ("common_name", "family", "genus", "description"):
        if field in payload:
            setattr(plant, field, str(payload.get(field) or "").strip() or None)
    if "scientific_name" in payload:
        new_sci = str(payload.get("scientific_name") or "").strip()[:255]
        if not new_sci:
            return jsonify({"error": "scientific_name cannot be empty."}), 400
        conflict = Plant.query.filter(
            Plant.scientific_name == new_sci, Plant.id != plant.id
        ).first()
        if conflict is not None:
            return jsonify({"error": "A plant species with this scientific name already exists."}), 409
        plant.scientific_name = new_sci

    record_admin_audit(
        admin_id=g.current_user.id,
        action="plant.update",
        target_type="plant",
        target_id=plant.id,
        details={"scientific_name": plant.scientific_name},
        commit=False,
    )
    db.session.commit()
    return jsonify({
        "plant": {
            "id": plant.id,
            "scientific_name": plant.scientific_name,
            "common_name": plant.common_name,
            "family": plant.family,
            "genus": plant.genus,
            "description": plant.description,
        }
    }), 200


@admin_bp.route("/plants/<int:plant_id>/care", methods=["PUT"])
@admin_required
def admin_upsert_plant_care(plant_id):
    """Create or update CareGuideline instructions for a plant species."""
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
            setattr(guideline, field, str(payload.get(field) or "").strip() or None)

    record_admin_audit(
        admin_id=g.current_user.id,
        action="care_guideline.upsert",
        target_type="plant",
        target_id=plant_id,
        details={"scientific_name": plant.scientific_name},
        commit=False,
    )
    db.session.commit()
    return jsonify({"message": "Care guideline saved.", "plant_id": plant_id}), 200


@admin_bp.route("/diseases/<int:diag_id>", methods=["PATCH", "DELETE"])
@admin_required
def admin_disease_detail(diag_id):
    """Update or remove a disease diagnosis record."""
    diag = db.session.get(DiseaseDiagnosis, diag_id)
    if diag is None:
        return jsonify({"error": "Disease diagnosis not found."}), 404

    if request.method == "DELETE":
        img_to_delete = diag.image_path
        db.session.delete(diag)
        record_admin_audit(
            admin_id=g.current_user.id,
            action="disease.delete",
            target_type="disease_diagnosis",
            target_id=diag_id,
            commit=False,
        )
        db.session.commit()
        if img_to_delete:
            delete_image(img_to_delete, local_root=current_app.static_folder)
        return jsonify({"message": "Disease record deleted."}), 200

    payload = request.get_json(silent=True) or {}
    for field in (
        "disease_name",
        "crop_health",
        "risk_level",
        "treatment_organic",
        "treatment_chemical",
        "symptoms",
    ):
        if field in payload:
            val = str(payload.get(field) or "").strip()
            if field == "disease_name" and not val:
                return jsonify({"error": "disease_name cannot be empty."}), 400
            setattr(diag, field, val or None)

    record_admin_audit(
        admin_id=g.current_user.id,
        action="disease.update",
        target_type="disease_diagnosis",
        target_id=diag_id,
        details={"disease_name": diag.disease_name},
        commit=False,
    )
    db.session.commit()
    return jsonify({"message": "Disease record updated."}), 200


@admin_bp.route("/api-usage", methods=["GET"])
@admin_required
def admin_api_usage():
    """Return recent external API usage logs and summary counts."""
    users = {u.id: u for u in User.query.all()}
    logs = (
        ApiUsageLog.query.order_by(ApiUsageLog.created_at.desc(), ApiUsageLog.id.desc())
        .limit(100)
        .all()
    )
    total = ApiUsageLog.query.count()
    success_count = ApiUsageLog.query.filter_by(success=True).count()
    failed_count = max(0, total - success_count)
    provider_counts = Counter(log.provider for log in logs)

    return jsonify({
        "summary": {
            "total": total,
            "successful": success_count,
            "failed": failed_count,
            "recent_by_provider": dict(provider_counts),
        },
        "logs": [
            {
                "id": log.id,
                "user_id": log.user_id,
                "user_email": users[log.user_id].email if log.user_id in users else "Guest",
                "endpoint": log.endpoint,
                "provider": log.provider,
                "http_status": log.http_status,
                "success": bool(log.success),
                "credit_deducted": bool(log.credit_deducted),
                "latency_ms": log.latency_ms,
                "error_message": log.error_message,
                "created_at": log.created_at.isoformat() if log.created_at else None,
            }
            for log in logs
        ],
    }), 200


@admin_bp.route("/contact-messages/<int:msg_id>", methods=["PATCH"])
@admin_required
def admin_update_feedback(msg_id):
    """Update user feedback message status and admin notes."""
    record = db.session.get(ContactMessage, msg_id)
    if record is None:
        return jsonify({"error": "Contact message not found."}), 404

    payload = request.get_json(silent=True) or {}
    if "status" in payload:
        new_status = str(payload.get("status") or "").strip()
        if new_status not in ALLOWED_FEEDBACK_STATUSES:
            return jsonify({"error": "Status must be New, In Progress, or Resolved."}), 400
        record.status = new_status
    if "admin_notes" in payload:
        record.admin_notes = str(payload.get("admin_notes") or "").strip() or None

    record_admin_audit(
        admin_id=g.current_user.id,
        action="feedback.update",
        target_type="contact_message",
        target_id=msg_id,
        details={"status": record.status},
        commit=False,
    )
    db.session.commit()
    return jsonify({
        "message": "Feedback updated.",
        "contact_message": {
            "id": record.id,
            "name": record.name,
            "email": record.email,
            "topic": record.topic,
            "message": record.message,
            "status": record.status,
            "admin_notes": record.admin_notes,
            "created_at": record.created_at.isoformat() if record.created_at else None,
        },
    }), 200


# -----------------------------
# ANNOUNCEMENTS, AUDIT LOGS, SETTINGS & EXPORTS
# -----------------------------


@admin_bp.route("/announcements", methods=["GET", "POST"])
@admin_required
def admin_announcements():
    """List or publish system announcements."""
    if request.method == "GET":
        items = Announcement.query.order_by(Announcement.created_at.desc()).all()
        return jsonify({"announcements": [_serialize_announcement(a) for a in items]}), 200

    payload = request.get_json(silent=True) or {}
    title = str(payload.get("title") or "").strip()
    message = str(payload.get("message") or "").strip()
    level = str(payload.get("level") or "info").strip().lower()
    is_active = _parse_bool(payload.get("is_active"), default=True)

    if len(title) < 2 or len(message) < 3:
        return jsonify({"error": "Title and message are required."}), 400
    if level not in ALLOWED_ANNOUNCEMENT_LEVELS:
        return jsonify({"error": "Level must be info, warning, or maintenance."}), 400

    ann = Announcement(
        title=title[:160],
        message=message,
        level=level,
        is_active=is_active,
        created_by=g.current_user.id,
    )
    db.session.add(ann)
    db.session.flush()
    record_admin_audit(
        admin_id=g.current_user.id,
        action="announcement.create",
        target_type="announcement",
        target_id=ann.id,
        details={"title": ann.title, "level": ann.level},
        commit=False,
    )
    db.session.commit()
    return jsonify({"announcement": _serialize_announcement(ann)}), 201


@admin_bp.route("/announcements/<int:ann_id>", methods=["PATCH", "DELETE"])
@admin_required
def admin_announcement_detail(ann_id):
    """Toggle/edit or delete an announcement."""
    ann = db.session.get(Announcement, ann_id)
    if ann is None:
        return jsonify({"error": "Announcement not found."}), 404

    if request.method == "DELETE":
        db.session.delete(ann)
        record_admin_audit(
            admin_id=g.current_user.id,
            action="announcement.delete",
            target_type="announcement",
            target_id=ann_id,
            commit=False,
        )
        db.session.commit()
        return jsonify({"message": "Announcement deleted."}), 200

    payload = request.get_json(silent=True) or {}
    if "title" in payload:
        title = str(payload.get("title") or "").strip()
        if not title:
            return jsonify({"error": "Title cannot be empty."}), 400
        ann.title = title[:160]
    if "message" in payload:
        msg = str(payload.get("message") or "").strip()
        if not msg:
            return jsonify({"error": "Message cannot be empty."}), 400
        ann.message = msg
    if "level" in payload:
        level = str(payload.get("level") or "").strip().lower()
        if level not in ALLOWED_ANNOUNCEMENT_LEVELS:
            return jsonify({"error": "Level must be info, warning, or maintenance."}), 400
        ann.level = level
    if "is_active" in payload:
        ann.is_active = _parse_bool(payload.get("is_active"), default=ann.is_active)

    record_admin_audit(
        admin_id=g.current_user.id,
        action="announcement.update",
        target_type="announcement",
        target_id=ann_id,
        details={"is_active": ann.is_active},
        commit=False,
    )
    db.session.commit()
    return jsonify({"announcement": _serialize_announcement(ann)}), 200


@admin_bp.route("/audit-logs", methods=["GET"])
@admin_required
def admin_audit_logs():
    """Return immutable audit log entries of administrative actions."""
    admins = {u.id: u for u in User.query.all()}
    logs = (
        AdminAuditLog.query.order_by(AdminAuditLog.created_at.desc(), AdminAuditLog.id.desc())
        .limit(150)
        .all()
    )
    return jsonify({
        "logs": [
            {
                "id": log.id,
                "admin_id": log.admin_id,
                "admin_email": admins[log.admin_id].email if log.admin_id in admins else "System",
                "action": log.action,
                "target_type": log.target_type,
                "target_id": log.target_id,
                "details": log.details,
                "created_at": log.created_at.isoformat() if log.created_at else None,
            }
            for log in logs
        ]
    }), 200


@admin_bp.route("/settings", methods=["GET", "PATCH"])
@admin_required
def admin_settings():
    """Read or update global weekly default credits and maintenance mode."""
    settings = get_system_settings()
    if request.method == "GET":
        return jsonify({
            "settings": {
                "default_weekly_credits": int(settings.default_weekly_credits),
                "maintenance_mode": bool(settings.maintenance_mode),
                "maintenance_message": settings.maintenance_message,
                "updated_at": settings.updated_at.isoformat() if settings.updated_at else None,
            }
        }), 200

    payload = request.get_json(silent=True) or {}
    changes = {}

    if "default_weekly_credits" in payload:
        try:
            new_default = int(payload.get("default_weekly_credits"))
        except (TypeError, ValueError):
            return jsonify({"error": "default_weekly_credits must be a non-negative integer."}), 400
        if new_default < 0:
            return jsonify({"error": "default_weekly_credits cannot be negative."}), 400
        changes["default_weekly_credits"] = {
            "from": settings.default_weekly_credits,
            "to": new_default,
        }
        settings.default_weekly_credits = new_default

    if "maintenance_mode" in payload:
        new_mode = _parse_bool(payload.get("maintenance_mode"), default=settings.maintenance_mode)
        changes["maintenance_mode"] = {"from": settings.maintenance_mode, "to": new_mode}
        settings.maintenance_mode = new_mode

    if "maintenance_message" in payload:
        msg = str(payload.get("maintenance_message") or "").strip()
        if not msg:
            return jsonify({"error": "maintenance_message cannot be empty."}), 400
        settings.maintenance_message = msg
        changes["maintenance_message"] = msg

    settings.updated_by = g.current_user.id
    record_admin_audit(
        admin_id=g.current_user.id,
        action="settings.update",
        target_type="system_settings",
        target_id="1",
        details=changes,
        commit=False,
    )
    db.session.commit()
    return jsonify({
        "message": "System settings updated.",
        "settings": {
            "default_weekly_credits": int(settings.default_weekly_credits),
            "maintenance_mode": bool(settings.maintenance_mode),
            "maintenance_message": settings.maintenance_message,
            "updated_at": settings.updated_at.isoformat() if settings.updated_at else None,
        },
    }), 200


@admin_bp.route("/export/<string:report_type>", methods=["GET"])
@admin_required
def admin_export_csv(report_type):
    """Export sanitized CSV reports for admins."""
    output = io.StringIO()
    writer = csv.writer(output)
    settings = get_system_settings()

    if report_type == "users":
        writer.writerow(["ID", "Name", "Email", "Phone", "Role", "Status", "Remaining Credits", "Bonus Credits", "Weekly Limit", "Created At"])
        for u in User.query.order_by(User.id.asc()).all():
            writer.writerow([
                u.id,
                _sanitize_csv_cell(u.name),
                _sanitize_csv_cell(u.email),
                _sanitize_csv_cell(u.phone),
                _sanitize_csv_cell(u.role),
                _sanitize_csv_cell(u.account_status),
                u.credits_remaining,
                u.bonus_credits,
                get_effective_weekly_limit(u, settings),
                u.created_at.isoformat() if u.created_at else "",
            ])
    elif report_type == "credits":
        writer.writerow(["ID", "User ID", "Action", "Service", "Amount", "Bucket", "Balance After", "Status", "Reason", "Created At"])
        for tx in CreditTransaction.query.order_by(CreditTransaction.created_at.desc(), CreditTransaction.id.desc()).limit(1000).all():
            writer.writerow([
                tx.id,
                tx.user_id,
                _sanitize_csv_cell(tx.action),
                _sanitize_csv_cell(tx.service),
                tx.amount,
                _sanitize_csv_cell(tx.source_bucket),
                tx.balance_after,
                _sanitize_csv_cell(tx.status),
                _sanitize_csv_cell(tx.reason),
                tx.created_at.isoformat() if tx.created_at else "",
            ])
    elif report_type == "scans":
        writer.writerow(["ID", "User ID", "Common Name", "Scientific Name", "Family", "Confidence", "Identified At"])
        for s in ScannedPlant.query.order_by(ScannedPlant.identified_at.desc()).limit(1000).all():
            writer.writerow([
                s.id,
                s.user_id or "",
                _sanitize_csv_cell(s.common_name),
                _sanitize_csv_cell(s.scientific_name),
                _sanitize_csv_cell(s.family),
                s.confidence if s.confidence is not None else "",
                s.identified_at.isoformat() if s.identified_at else "",
            ])
    elif report_type == "diagnoses":
        writer.writerow(["ID", "User ID", "Crop", "Health", "Disease Name", "Risk Level", "Confidence", "Saved", "Diagnosed At"])
        for d in DiseaseDiagnosis.query.order_by(DiseaseDiagnosis.diagnosed_at.desc()).limit(1000).all():
            writer.writerow([
                d.id,
                d.user_id or "",
                _sanitize_csv_cell(d.crop_name),
                _sanitize_csv_cell(d.crop_health),
                _sanitize_csv_cell(d.disease_name),
                _sanitize_csv_cell(d.risk_level),
                d.confidence if d.confidence is not None else "",
                d.is_saved,
                d.diagnosed_at.isoformat() if d.diagnosed_at else "",
            ])
    elif report_type == "api_usage":
        writer.writerow(["ID", "User ID", "Endpoint", "Provider", "HTTP Status", "Success", "Credit Deducted", "Latency ms", "Error", "Created At"])
        for log in ApiUsageLog.query.order_by(ApiUsageLog.created_at.desc(), ApiUsageLog.id.desc()).limit(1000).all():
            writer.writerow([
                log.id,
                log.user_id or "",
                _sanitize_csv_cell(log.endpoint),
                _sanitize_csv_cell(log.provider),
                log.http_status,
                log.success,
                log.credit_deducted,
                log.latency_ms if log.latency_ms is not None else "",
                _sanitize_csv_cell(log.error_message),
                log.created_at.isoformat() if log.created_at else "",
            ])
    elif report_type == "audit_logs":
        writer.writerow(["ID", "Admin ID", "Action", "Target Type", "Target ID", "Details", "Created At"])
        for a in AdminAuditLog.query.order_by(AdminAuditLog.created_at.desc(), AdminAuditLog.id.desc()).limit(1000).all():
            writer.writerow([
                a.id,
                a.admin_id or "",
                _sanitize_csv_cell(a.action),
                _sanitize_csv_cell(a.target_type),
                _sanitize_csv_cell(a.target_id),
                _sanitize_csv_cell(a.details),
                a.created_at.isoformat() if a.created_at else "",
            ])
    elif report_type == "feedback":
        writer.writerow(["ID", "Name", "Email", "Topic", "Status", "Message", "Admin Notes", "Created At"])
        for m in ContactMessage.query.order_by(ContactMessage.created_at.desc()).limit(1000).all():
            writer.writerow([
                m.id,
                _sanitize_csv_cell(m.name),
                _sanitize_csv_cell(m.email),
                _sanitize_csv_cell(m.topic),
                _sanitize_csv_cell(m.status),
                _sanitize_csv_cell(m.message),
                _sanitize_csv_cell(m.admin_notes),
                m.created_at.isoformat() if m.created_at else "",
            ])
    else:
        return jsonify({"error": "Unsupported CSV report type."}), 400

    record_admin_audit(
        admin_id=g.current_user.id,
        action="report.export_csv",
        target_type="export",
        target_id=report_type,
    )

    csv_body = output.getvalue()
    return Response(
        csv_body,
        status=200,
        mimetype="text/csv",
        headers={
            "Content-Disposition": f'attachment; filename="greenguard-{report_type}.csv"'
        },
    )
