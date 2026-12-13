import base64
import os
import time
from datetime import date
import requests
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from flask_login import LoginManager

from modules import db, User, ScannedPlant, Reminder

# -----------------------------
# CONFIGURATION
# -----------------------------

PLANTNET_API_KEY = os.environ.get("PLANTNET_API_KEY", "2b10ZWgG9bP6VL4KbUioD7ku")
PLANTNET_API_URL = f"https://my-api.plantnet.org/v2/identify/all?api-key={PLANTNET_API_KEY}"

# Disease Identification uses Kindwise Crop.health keyless trial endpoint (agents.kindwise.com)
# or official endpoint if CROP_HEALTH_API_KEY is set
CROP_HEALTH_API_KEY = os.environ.get("CROP_HEALTH_API_KEY", "")
CROP_HEALTH_URL = (
    "https://crop.kindwise.com/api/v1/identification"
    if CROP_HEALTH_API_KEY
    else "https://agents.kindwise.com/crop_health/identification"
)

app = Flask(__name__, static_folder=".", static_url_path="")
app.secret_key = os.environ.get("FLASK_SECRET_KEY", "secret_key")

CORS(app)

# -----------------------------
# DATABASE CONFIGURATION
# -----------------------------

DEFAULT_MYSQL_URI = "mysql+pymysql://root:@localhost:3306/plant_system"
try:
    import pymysql  # noqa: F401
    app.config["SQLALCHEMY_DATABASE_URI"] = os.environ.get("DATABASE_URL", DEFAULT_MYSQL_URI)
except ImportError:
    app.config["SQLALCHEMY_DATABASE_URI"] = os.environ.get("DATABASE_URL", "sqlite:///plant_system.db")

app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
db.init_app(app)

# -----------------------------
# MAIL / REMINDERS CONFIGURATION
# -----------------------------

app.config["MAIL_SERVER"] = "smtp.gmail.com"
app.config["MAIL_PORT"] = 587
app.config["MAIL_USE_TLS"] = True
app.config["MAIL_USERNAME"] = os.environ.get("MAIL_USERNAME", "PlantWorld.app@gmail.com")
app.config["MAIL_PASSWORD"] = os.environ.get("MAIL_PASSWORD", "")


def send_email(to, subject, body):
    # Placeholder until Flask-Mail is initialized if needed
    pass


@app.route("/send_reminders")
def send_reminders():
    today = date.today()

    reminders = Reminder.query.filter_by(
        due_date=today,
        status="Pending",
        email_sent=False,
    ).all()

    for r in reminders:
        user = User.query.get(r.user_id)
        if user and user.email:
            send_email(
                user.email,
                "Plant Reminder",
                f"Reminder: Your plant '{r.plant_name}' needs {r.reminder_type} today!",
            )
            r.email_sent = True

    db.session.commit()

    return jsonify({"message": "Emails sent"})


# -----------------------------
# LOGIN MANAGER
# -----------------------------

login_manager = LoginManager()
login_manager.init_app(app)


@login_manager.user_loader
def load_user(user_id):
    return User.query.get(int(user_id))


# -----------------------------
# FRONTEND ENTRY ROUTE
# -----------------------------

@app.route("/")
def home():
    return send_from_directory(".", "identifier.html")


# -----------------------------
# IDENTIFY PLANT
# -----------------------------

@app.route("/identify", methods=["POST"])
def identify_plant():
    if "plant_image" not in request.files:
        return jsonify({"error": "No image file provided"}), 400

    file = request.files["plant_image"]
    image_bytes = file.read()
    if not image_bytes:
        return jsonify({"error": "Uploaded image is empty"}), 400

    try:
        filename = file.filename or "plant.jpg"
        mimetype = file.mimetype or "image/jpeg"
        files = [
            ("images", (filename, image_bytes, mimetype))
        ]

        response = requests.post(PLANTNET_API_URL, files=files, timeout=30)

        if response.status_code == 404:
            return jsonify({"error": "No plant matches found"}), 404

        response.raise_for_status()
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

        return jsonify({"results": plant_results})

    except requests.exceptions.RequestException as e:
        return jsonify({"error": f"PlantNet API request failed: {str(e)}"}), 502
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# -----------------------------
# DETECT PLANT DISEASE (Kindwise Crop.health Trial Proxy)
# -----------------------------

def _extract_text(value, fallback=""):
    if isinstance(value, dict):
        return value.get("value") or value.get("text") or fallback
    if isinstance(value, list):
        return ", ".join(str(v) for v in value if v) or fallback
    return str(value) if value else fallback


@app.route("/detect_disease", methods=["POST"])
def detect_disease():
    uploaded_files = request.files.getlist("image") or request.files.getlist("plant_image")
    if not uploaded_files:
        return jsonify({"error": "No image file provided"}), 400

    encoded_images = []
    for file in uploaded_files[:5]:
        image_bytes = file.read()
        if image_bytes:
            encoded_images.append(base64.b64encode(image_bytes).decode("ascii"))

    if not encoded_images:
        return jsonify({"error": "Uploaded image is empty"}), 400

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
    if CROP_HEALTH_API_KEY:
        headers["Api-Key"] = CROP_HEALTH_API_KEY

    try:
        response = requests.post(
            CROP_HEALTH_URL,
            params=params,
            json=payload,
            headers=headers,
            timeout=30,
        )

        if response.status_code in (400, 401, 402, 403, 429):
            if response.status_code in (402, 429):
                return jsonify({
                    "error": "Kindwise free trial daily limit reached for this IP. Try again later or set CROP_HEALTH_API_KEY."
                }), response.status_code
            err_msg = f"Kindwise API returned HTTP {response.status_code}."
            try:
                err_data = response.json()
                err_msg = err_data.get("message") or err_data.get("error") or err_data.get("detail") or err_msg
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
        detected_crops = [
            c.get("name")
            for c in crop_suggestions[:3]
            if c.get("name")
        ]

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
                "treatment_organic": "; ".join(biological) if isinstance(biological, list) else _extract_text(biological),
                "treatment_chemical": "; ".join(chemical) if isinstance(chemical, list) else _extract_text(chemical),
                "preventive_measures": prevention if isinstance(prevention, list) else ([str(prevention)] if prevention else []),
                "images": ref_images,
            })

        return jsonify({
            "crop_health": crop_health,
            "crops": detected_crops,
            "access_token": api_data.get("access_token") or "",
            "results": diagnoses,
        })

    except requests.exceptions.RequestException as e:
        return jsonify({"error": f"Kindwise Disease API request failed: {str(e)}"}), 502
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# -----------------------------
# SAVE PLANT (WITH IMAGE)
# -----------------------------

@app.route("/save_plant", methods=["POST"])
def save_plant():
    if "plant_image" not in request.files:
        return jsonify({"error": "No image uploaded"}), 400

    try:
        file = request.files["plant_image"]

        upload_folder = os.path.join("static", "uploads")
        os.makedirs(upload_folder, exist_ok=True)

        filename = f"{int(time.time() * 1000)}.jpg"
        filepath = os.path.join(upload_folder, filename)
        file.save(filepath)

        raw_user_id = request.form.get("user_id")
        try:
            user_id = int(raw_user_id) if raw_user_id not in (None, "", "null", "undefined") else None
        except ValueError:
            user_id = None

        raw_confidence = request.form.get("confidence")
        try:
            confidence = float(raw_confidence) if raw_confidence not in (None, "", "null", "undefined") else None
        except ValueError:
            confidence = None

        common_name = request.form.get("common_name")
        scientific_name = request.form.get("scientific_name")
        family = request.form.get("family")
        genus = request.form.get("genus")

        query = ScannedPlant.query.filter_by(scientific_name=scientific_name)
        if user_id is not None:
            query = query.filter_by(user_id=user_id)
        existing = query.first()

        if existing:
            return jsonify({"message": "Plant already exists"}), 200

        plant = ScannedPlant(
            common_name=common_name,
            scientific_name=scientific_name,
            family=family,
            genus=genus,
            confidence=confidence,
            user_id=user_id,
            image_path=filepath.replace("\\", "/"),
        )

        db.session.add(plant)
        db.session.commit()

        return jsonify({"message": "Plant saved successfully", "id": plant.id})

    except Exception as e:
        return jsonify({"error": str(e)}), 500


# -----------------------------
# GET PLANTS
# -----------------------------

@app.route("/plants")
def get_plants():
    plants = ScannedPlant.query.all()

    plant_list = []
    for p in plants:
        plant_list.append({
            "id": p.id,
            "common_name": p.common_name,
            "scientific_name": p.scientific_name,
            "family": p.family,
            "genus": p.genus,
            "confidence": p.confidence,
            "image_path": p.image_path,
        })

    return jsonify(plant_list)


# -----------------------------
# RUN APP
# -----------------------------

if __name__ == "__main__":
    with app.app_context():
        try:
            db.create_all()
        except Exception as exc:
            print(f"Warning: could not initialize database tables: {exc}")
    app.run(debug=True)
