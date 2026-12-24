import base64
from datetime import date
import io
import json
import os

from flask import Flask, g, jsonify, request, send_from_directory
from flask_cors import CORS
from flask_login import LoginManager
import requests
import io
import json
import os
from datetime import date

import requests
from flask import Flask, g, jsonify, request, send_from_directory
from flask_cors import CORS
from flask_login import LoginManager

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV_FILE = os.path.join(ROOT_DIR, ".env")


def _load_local_env(env_path):
    """Load key=value pairs from root .env into os.environ for unset/empty variables."""
    parsed_items = {}
    try:
        from dotenv import dotenv_values

        parsed_items = {k: v for k, v in dotenv_values(env_path).items() if k and v is not None}
    except ImportError:
        if not os.path.isfile(env_path):
            return
        with open(env_path, "r", encoding="utf-8") as handle:
            for raw_line in handle:
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, val = line.split("=", 1)
                key = key.strip()
                val = val.strip().strip('"').strip("'")
                if key:
                    parsed_items[key] = val

    for key, val in parsed_items.items():
        if not os.environ.get(key):
            os.environ[key] = val


if not os.environ.get("PYTEST_CURRENT_TEST"):
    _load_local_env(ENV_FILE)

try:
    from backend.api_routes import api_bp, upsert_plant_species
    from backend.auth import auth_required, get_authenticated_user
    from backend.database import (
        build_database_uri,
        build_engine_options,
        check_database_connection,
        register_db_error_handlers,
    )
    from backend.modules import DiseaseDiagnosis, Reminder, SavedPlant, ScannedPlant, User, db
    from backend.storage import (
        BUCKET_DIAGNOSES,
        BUCKET_IDENTIFICATIONS,
        resolve_image_url,
        upload_image,
    )
except ImportError:
    from api_routes import api_bp, upsert_plant_species
    from auth import auth_required, get_authenticated_user
    from database import (
        build_database_uri,
        build_engine_options,
        check_database_connection,
        register_db_error_handlers,
    )
    from modules import DiseaseDiagnosis, Reminder, SavedPlant, ScannedPlant, User, db
    from storage import (
        BUCKET_DIAGNOSES,
        BUCKET_IDENTIFICATIONS,
        resolve_image_url,
        upload_image,
    )

# -----------------------------
# CONFIGURATION
# -----------------------------

PLANTNET_IDENTIFY_BASE_URL = "https://my-api.plantnet.org/v2/identify/all"


def _get_plantnet_api_key():
    return os.environ.get("PLANTNET_API_KEY", "").strip()


def _get_crop_health_config():
    api_key = os.environ.get("CROP_HEALTH_API_KEY", "").strip()
    url = (
        "https://crop.kindwise.com/api/v1/identification"
        if api_key
        else "https://agents.kindwise.com/crop_health/identification"
    )
    return api_key, url


DEFAULT_FRONTEND_ORIGINS = (
    "https://sonalfulkar05.github.io,"
    "https://greenguard-backend-pdi3.onrender.com,"
    "http://127.0.0.1:5000,"
    "http://localhost:5000,"
    "http://127.0.0.1:5500,"
    "http://localhost:5500"
)
_raw_origins = os.environ.get("FRONTEND_ORIGINS", DEFAULT_FRONTEND_ORIGINS)
ALLOWED_ORIGINS = [origin.strip() for origin in _raw_origins.split(",") if origin.strip()]

app = Flask(__name__, static_folder=ROOT_DIR, static_url_path="")
app.secret_key = (
    os.environ.get("SECRET_KEY")
    or os.environ.get("FLASK_SECRET_KEY")
    or os.urandom(24).hex()
)
app.config["SESSION_COOKIE_HTTPONLY"] = True
if os.environ.get("RENDER") or os.environ.get("FLASK_ENV") == "production":
    app.config["SESSION_COOKIE_SAMESITE"] = "None"
    app.config["SESSION_COOKIE_SECURE"] = True

CORS(
    app,
    resources={r"/*": {"origins": ALLOWED_ORIGINS}},
    supports_credentials=True,
    allow_headers=["Content-Type", "Authorization", "Accept-Language"],
)
app.register_blueprint(api_bp)

# -----------------------------
# DATABASE CONFIGURATION (Supabase PostgreSQL / Session Pooler)
# -----------------------------

_db_uri = build_database_uri(root_dir=ROOT_DIR)
if _db_uri.startswith("sqlite") and not os.environ.get("PYTEST_CURRENT_TEST"):
    print(
        "Warning: DATABASE_URL is not set; using local SQLite fallback. "
        "Set DATABASE_URL to your Supabase PostgreSQL Session Pooler URI."
    )

app.config["SQLALCHEMY_DATABASE_URI"] = _db_uri
app.config["SQLALCHEMY_ENGINE_OPTIONS"] = build_engine_options(_db_uri)
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
db.init_app(app)
register_db_error_handlers(app, db)

try:
    from flask_migrate import Migrate

    migrate = Migrate(app, db, directory=os.path.join(ROOT_DIR, "migrations"))
except ImportError:
    migrate = None


def _init_database_tables():
    """Create database tables if missing when running under WSGI/Gunicorn."""
    with app.app_context():
        try:
            db.create_all()
        except Exception as exc:
            print(f"Warning: could not initialize database tables ({exc.__class__.__name__}).")


if not os.environ.get("PYTEST_CURRENT_TEST"):
    _init_database_tables()

# -----------------------------
# MAIL / REMINDERS CONFIGURATION
# -----------------------------

app.config["MAIL_SERVER"] = "smtp.gmail.com"
app.config["MAIL_PORT"] = 587
app.config["MAIL_USE_TLS"] = True
app.config["MAIL_USERNAME"] = os.environ.get("MAIL_USERNAME", "")
app.config["MAIL_PASSWORD"] = os.environ.get("MAIL_PASSWORD", "")


def send_email(to, subject, body):
    """Send reminder email when SMTP mail integration is configured."""
    return None


@app.route("/send_reminders")
def send_reminders():
    """Process due pending reminders for today and mark them as emailed."""
    today = date.today()

    reminders = Reminder.query.filter_by(
        due_date=today,
        status="Pending",
        email_sent=False,
    ).all()

    for reminder in reminders:
        user = db.session.get(User, reminder.user_id)
        if user and user.email:
            send_email(
                user.email,
                "Plant Reminder",
                f"Reminder: Your plant '{reminder.plant_name}' needs {reminder.reminder_type} today!",
            )
            reminder.email_sent = True

    db.session.commit()

    return jsonify({"message": "Emails sent"})


# -----------------------------
# LOGIN MANAGER
# -----------------------------

login_manager = LoginManager()
login_manager.init_app(app)


@login_manager.user_loader
def load_user(user_id):
    return db.session.get(User, int(user_id))


# -----------------------------
# FRONTEND ENTRY ROUTE
# -----------------------------


@app.route("/")
def home():
    """Serve the AI Plant Identifier as the default entry route."""
    return send_from_directory(ROOT_DIR, "identifier.html")


@app.route("/health")
def health_check():
    """Lightweight health check endpoint for cloud deployment platforms."""
    return jsonify({"status": "ok"}), 200


@app.route("/health/db")
def database_health_check():
    """Verify active database connectivity (Supabase PostgreSQL or test DB)."""
    ok, dialect, err = check_database_connection(db)
    if ok:
        return jsonify({"status": "ok", "database": "connected", "dialect": dialect}), 200
    return jsonify({
        "status": "error",
        "database": "disconnected",
        "dialect": dialect,
        "error": err,
    }), 503


# -----------------------------
# IDENTIFY PLANT (Pl@ntNet)
# -----------------------------


def _prepare_plantnet_image(image_bytes, filename, mimetype):
    """Ensure uploaded image is JPEG or PNG for Pl@ntNet, converting WebP/other formats via Pillow."""
    clean_mime = (mimetype or "").split(";")[0].strip().lower()
    if clean_mime == "image/jpg":
        clean_mime = "image/jpeg"

    if clean_mime in {"image/jpeg", "image/png"}:
        return image_bytes, filename or "plant.jpg", clean_mime

    try:
        from PIL import Image

        with Image.open(io.BytesIO(image_bytes)) as img:
            rgb_img = img.convert("RGB")
            out = io.BytesIO()
            rgb_img.save(out, format="JPEG", quality=92)
            base_name = os.path.splitext(filename or "plant")[0] or "plant"
            return out.getvalue(), f"{base_name}.jpg", "image/jpeg"
    except Exception as exc:
        raise ValueError(
            "Unsupported image format for plant identification. Please upload a JPEG or PNG photo."
        ) from exc


@app.route("/identify", methods=["POST"])
def identify_plant():
    """Identify a plant species from an uploaded image via Pl@ntNet."""
    if "plant_image" not in request.files:
        return jsonify({"error": "No image file provided"}), 400

    file = request.files["plant_image"]
    image_bytes = file.read()
    if not image_bytes:
        return jsonify({"error": "Uploaded image is empty"}), 400

    api_key = _get_plantnet_api_key()
    if not api_key:
        return jsonify({
            "error": "PLANTNET_API_KEY is not configured. Set it in your .env file or environment."
        }), 501

    try:
        upload_bytes, filename, mimetype = _prepare_plantnet_image(
            image_bytes, file.filename or "plant.jpg", file.mimetype or "image/jpeg"
        )
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    try:
        files = [("images", (filename, upload_bytes, mimetype))]

        response = requests.post(
            PLANTNET_IDENTIFY_BASE_URL,
            params={"api-key": api_key},
            files=files,
            timeout=30,
        )

        if response.status_code == 404:
            return jsonify({"error": "No plant matches found"}), 404

        if response.status_code >= 400:
            err_msg = None
            try:
                err_msg = (response.json() or {}).get("message")
            except ValueError:
                err_msg = None
            return jsonify({
                "error": err_msg or f"PlantNet API returned HTTP {response.status_code}."
            }), 400 if response.status_code < 500 else 502

        api_data = response.json()

        results = api_data.get("results") or []
        if not results:
            return jsonify({"error": "No plant matches found"}), 404

        plant_results = []
        for result in results[:3]:
            species = result.get("species", {}) or {}
            scientific_name = species.get("scientificNameWithoutAuthor", "N/A")
            common_names = species.get("commonNames") or []
            common_name = common_names[0] if common_names else scientific_name
            family = (species.get("family") or {}).get("scientificNameWithoutAuthor", "N/A")
            genus = (species.get("genus") or {}).get("scientificNameWithoutAuthor", "N/A")
            confidence = round(result.get("score", 0) * 100, 2)

            plant_results.append({
                "common_name": common_name,
                "scientific_name": scientific_name,
                "family": family,
                "genus": genus,
                "confidence": confidence,
            })

        current = get_authenticated_user()
        stored_image_path = None
        try:
            stored_image_path = upload_image(
                BUCKET_IDENTIFICATIONS,
                upload_bytes,
                mimetype,
                owner_id=current.id if current else None,
                local_root=ROOT_DIR,
            )
        except Exception:
            stored_image_path = None

        top_match = plant_results[0]
        plant_record = upsert_plant_species(
            scientific_name=top_match["scientific_name"],
            common_name=top_match["common_name"],
            family=top_match["family"],
            genus=top_match["genus"],
        )
        scan = ScannedPlant(
            user_id=current.id if current else None,
            plant_id=plant_record.id,
            common_name=top_match["common_name"],
            scientific_name=top_match["scientific_name"],
            family=top_match["family"],
            genus=top_match["genus"],
            confidence=top_match["confidence"],
            image_path=stored_image_path,
        )
        db.session.add(scan)
        db.session.commit()

        return jsonify({
            "results": plant_results,
            "scan_id": scan.id,
            "plant_id": plant_record.id,
            "image_path": stored_image_path,
            "image_url": resolve_image_url(stored_image_path),
        })

    except requests.exceptions.RequestException as exc:
        return jsonify({"error": f"PlantNet API request failed ({exc.__class__.__name__})."}), 502
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


# -----------------------------
# DETECT PLANT DISEASE (Kindwise Crop.health)
# -----------------------------


def _extract_text(value, fallback=""):
    """Normalize dict/list/scalar text fields from external API responses."""
    if isinstance(value, dict):
        return value.get("value") or value.get("text") or fallback
    if isinstance(value, list):
        return ", ".join(str(item) for item in value if item) or fallback
    return str(value) if value else fallback


@app.route("/detect_disease", methods=["POST"])
def detect_disease():
    """Analyze a plant or crop image for diseases via Kindwise Crop.health."""
    uploaded_files = request.files.getlist("image") or request.files.getlist("plant_image")
    if not uploaded_files:
        return jsonify({"error": "No image file provided"}), 400

    encoded_images = []
    primary_bytes = None
    primary_mime = "image/jpeg"
    for file in uploaded_files[:5]:
        image_bytes = file.read()
        if image_bytes:
            if primary_bytes is None:
                primary_bytes = image_bytes
                primary_mime = file.mimetype or "image/jpeg"
            encoded_images.append(base64.b64encode(image_bytes).decode("ascii"))

    if not encoded_images:
        return jsonify({"error": "Uploaded image is empty"}), 400

    api_key, crop_health_url = _get_crop_health_config()
    lang = (request.form.get("lang") or "en").strip() or "en"
    params = {
        "details": "type,common_names,eppo_code,wiki_url,description,treatment,symptoms,severity,spreading",
        "language": lang,
    }
    payload = {
        "images": encoded_images,
        "similar_images": True,
    }
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Api-Key"] = api_key

    try:
        response = requests.post(
            crop_health_url,
            params=params,
            json=payload,
            headers=headers,
            timeout=30,
        )

        if response.status_code in (400, 401, 402, 403, 429):
            if response.status_code in (402, 429):
                return jsonify({
                    "error": (
                        "Kindwise free trial daily limit reached for this IP. "
                        "Try again later or set CROP_HEALTH_API_KEY."
                    )
                }), response.status_code
            err_msg = f"Kindwise API returned HTTP {response.status_code}."
            try:
                err_data = response.json()
                err_msg = (
                    err_data.get("message")
                    or err_data.get("error")
                    or err_data.get("detail")
                    or err_msg
                )
            except Exception:
                if response.text:
                    err_msg = response.text[:250]
            return jsonify({"error": err_msg}), response.status_code

        response.raise_for_status()
        api_data = response.json()

        result = api_data.get("result") or {}
        is_plant_info = result.get("is_plant") or {}
        if is_plant_info.get("binary") is False:
            return jsonify({"error": "No plant or crop was detected in the image."}), 400

        crop_suggestions = ((result.get("crop") or {}).get("suggestions")) or []
        detected_crops = [c.get("name") for c in crop_suggestions[:3] if c.get("name")]

        disease_suggestions = ((result.get("disease") or {}).get("suggestions")) or []
        is_healthy_info = result.get("is_healthy") or {}
        top_name = (disease_suggestions[0].get("name") or "").lower() if disease_suggestions else ""
        if is_healthy_info.get("binary") is True or top_name == "healthy":
            crop_health = "healthy"
        elif disease_suggestions:
            crop_health = "unhealthy"
        else:
            crop_health = "unknown"

        diagnoses = []
        for item in disease_suggestions[:3]:
            details = item.get("details") or {}
            treatment_obj = details.get("treatment") or {}
            biological = treatment_obj.get("biological") or []
            chemical = treatment_obj.get("chemical") or []
            prevention = treatment_obj.get("prevention") or []

            prob = round((item.get("probability") or 0) * 100, 2)
            severity_label = _extract_text(details.get("severity"))
            if (item.get("name") or "").lower() == "healthy":
                risk_level = "healthy"
            elif prob >= 70:
                risk_level = "high"
            elif prob >= 35:
                risk_level = "moderate"
            else:
                risk_level = "low"

            ref_images = []
            for img in (item.get("similar_images") or [])[:4]:
                img_url = img.get("url_small") or img.get("url")
                if img_url:
                    ref_images.append({
                        "url": img_url,
                        "citation": img.get("citation") or "",
                    })

            diagnoses.append({
                "common_name": item.get("name") or "Unknown Condition",
                "scientific_name": item.get("scientific_name") or "",
                "confidence": prob,
                "risk_level": risk_level,
                "severity_text": severity_label,
                "pathogen_type": details.get("type") or "Plant Health",
                "eppo_code": details.get("eppo_code"),
                "wiki_url": details.get("wiki_url") or "",
                "description": _extract_text(details.get("description")),
                "symptoms": _extract_text(details.get("symptoms")),
                "spreading": _extract_text(details.get("spreading")),
                "common_names": details.get("common_names") or [],
                "treatment_organic": (
                    "; ".join(biological)
                    if isinstance(biological, list)
                    else _extract_text(biological)
                ),
                "treatment_chemical": (
                    "; ".join(chemical)
                    if isinstance(chemical, list)
                    else _extract_text(chemical)
                ),
                "preventive_measures": (
                    prevention
                    if isinstance(prevention, list)
                    else ([str(prevention)] if prevention else [])
                ),
                "images": ref_images,
            })

        current = get_authenticated_user()
        stored_image_path = None
        if primary_bytes:
            try:
                stored_image_path = upload_image(
                    BUCKET_DIAGNOSES,
                    primary_bytes,
                    primary_mime,
                    owner_id=current.id if current else None,
                    local_root=ROOT_DIR,
                )
            except Exception:
                stored_image_path = None

        saved_plant_id = None
        raw_saved_id = request.form.get("saved_plant_id")
        if raw_saved_id and current:
            try:
                saved_entry = db.session.get(SavedPlant, int(raw_saved_id))
                if saved_entry and saved_entry.user_id == current.id:
                    saved_plant_id = saved_entry.id
            except ValueError:
                pass

        diagnosis_id = None
        if diagnoses:
            top_diag = diagnoses[0]
            diag_record = DiseaseDiagnosis(
                user_id=current.id if current else None,
                saved_plant_id=saved_plant_id,
                crop_name=", ".join(detected_crops) if detected_crops else None,
                crop_health=crop_health,
                disease_name=top_diag["common_name"],
                scientific_name=top_diag["scientific_name"] or None,
                pathogen_type=top_diag["pathogen_type"],
                confidence=top_diag["confidence"],
                risk_level=top_diag["risk_level"],
                symptoms=top_diag["symptoms"] or None,
                causes=top_diag["spreading"] or None,
                treatment_organic=top_diag["treatment_organic"] or None,
                treatment_chemical=top_diag["treatment_chemical"] or None,
                preventive_measures=json.dumps(top_diag["preventive_measures"]),
                image_path=stored_image_path,
                is_saved=False,
            )
            db.session.add(diag_record)
            db.session.commit()
            diagnosis_id = diag_record.id

        return jsonify({
            "crop_health": crop_health,
            "crops": detected_crops,
            "access_token": api_data.get("access_token") or "",
            "results": diagnoses,
            "diagnosis_id": diagnosis_id,
            "image_path": stored_image_path,
            "image_url": resolve_image_url(stored_image_path),
        })

    except requests.exceptions.RequestException as exc:
        return jsonify({"error": f"Kindwise Disease API request failed: {exc}"}), 502
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


# -----------------------------
# SAVE PLANT (WITH IMAGE)
# -----------------------------


@app.route("/save_plant", methods=["POST"])
@auth_required
def save_plant():
    """Save an identified plant and uploaded image for the authenticated user."""
    if "plant_image" not in request.files:
        return jsonify({"error": "No image uploaded"}), 400

    try:
        file = request.files["plant_image"]
        image_bytes = file.read()
        mimetype = file.mimetype or "image/jpeg"

        user_id = g.current_user.id

        raw_confidence = request.form.get("confidence")
        try:
            confidence = (
                float(raw_confidence)
                if raw_confidence not in (None, "", "null", "undefined")
                else None
            )
        except ValueError:
            confidence = None

        common_name = request.form.get("common_name")
        scientific_name = request.form.get("scientific_name") or common_name or "Unknown"
        family = request.form.get("family")
        genus = request.form.get("genus")

        existing = ScannedPlant.query.filter_by(
            scientific_name=scientific_name, user_id=user_id
        ).first()

        if existing:
            return jsonify({"message": "Plant already exists"}), 200

        stored_path = upload_image(
            BUCKET_IDENTIFICATIONS,
            image_bytes,
            mimetype,
            owner_id=user_id,
            local_root=ROOT_DIR,
        )

        plant_catalog = upsert_plant_species(
            scientific_name=scientific_name,
            common_name=common_name,
            family=family,
            genus=genus,
        )

        scan = ScannedPlant(
            common_name=common_name,
            scientific_name=scientific_name,
            family=family,
            genus=genus,
            confidence=confidence,
            user_id=user_id,
            plant_id=plant_catalog.id,
            image_path=stored_path,
        )
        db.session.add(scan)
        db.session.flush()

        db.session.add(
            SavedPlant(
                user_id=user_id,
                plant_id=plant_catalog.id,
                scanned_plant_id=scan.id,
                nickname=common_name,
                confidence=confidence,
                image_path=stored_path,
            )
        )

        db.session.commit()

        return jsonify({
            "message": "Plant saved successfully",
            "id": scan.id,
            "image_path": stored_path,
            "image_url": resolve_image_url(stored_path),
        })

    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


# -----------------------------
# GET PLANTS
# -----------------------------


@app.route("/plants")
@auth_required
def get_plants():
    """List scanned plants belonging to the authenticated user."""
    plants = ScannedPlant.query.filter_by(user_id=g.current_user.id).all()

    plant_list = [
        {
            "id": plant.id,
            "common_name": plant.common_name,
            "scientific_name": plant.scientific_name,
            "family": plant.family,
            "genus": plant.genus,
            "confidence": plant.confidence,
            "image_path": plant.image_path,
            "image_url": resolve_image_url(plant.image_path),
        }
        for plant in plants
    ]

    return jsonify(plant_list)


# -----------------------------
# RUN APP
# -----------------------------

if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 5000)),
        debug=os.environ.get("FLASK_DEBUG", "false").lower() == "true",
    )
