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

# Disease Identification uses Kindwise / Plant.id v3 API
# Docs: https://documenter.getpostman.com/view/24599534/2s93z5A4v2
PLANT_ID_API_KEY = os.environ.get("PLANT_ID_API_KEY", "")
PLANT_ID_HEALTH_URL = "https://plant.id/api/v3/health_assessment"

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
# DETECT PLANT DISEASE (Plant.id v3 / Kindwise)
# -----------------------------

@app.route("/detect_disease", methods=["POST"])
def detect_disease():
    uploaded_files = request.files.getlist("plant_image") or request.files.getlist("images")
    if not uploaded_files:
        return jsonify({"error": "No image file provided"}), 400

    encoded_images = []
    for file in uploaded_files[:5]:
        image_bytes = file.read()
        if image_bytes:
            encoded_images.append(base64.b64encode(image_bytes).decode("ascii"))

    if not encoded_images:
        return jsonify({"error": "Uploaded image is empty"}), 400

    if not PLANT_ID_API_KEY:
        return jsonify({
            "error": "PLANT_ID_API_KEY is not set. Get your Kindwise Plant.id v3 API key (https://admin.kindwise.com/) and set PLANT_ID_API_KEY."
        }), 501

    params = {
        "details": "local_name,description,url,treatment,classification,common_names,cause",
        "language": (request.form.get("lang") or "en").strip() or "en",
    }
    payload = {
        "images": encoded_images,
        "similar_images": True,
    }
    headers = {
        "Api-Key": PLANT_ID_API_KEY,
        "Content-Type": "application/json",
    }

    try:
        response = requests.post(
            PLANT_ID_HEALTH_URL,
            params=params,
            json=payload,
            headers=headers,
            timeout=30,
        )

        if response.status_code in (400, 401, 403, 429):
            err_msg = f"Plant.id API returned HTTP {response.status_code}."
            try:
                err_data = response.json()
                err_msg = err_data.get("message") or err_data.get("error") or err_msg
            except Exception:
                if response.text:
                    err_msg = response.text[:250]
            return jsonify({"error": err_msg}), response.status_code

        response.raise_for_status()
        api_data = response.json()

        result = api_data.get("result") or {}
        is_plant = (result.get("is_plant") or {}).get("binary", True)
        if not is_plant:
            return jsonify({"error": "The uploaded image does not appear to contain a plant."}), 400

        is_healthy_info = result.get("is_healthy") or {}
        is_healthy = bool(is_healthy_info.get("binary", False))
        is_healthy_prob = round((is_healthy_info.get("probability") or 0) * 100, 2)
        suggestions = ((result.get("disease") or {}).get("suggestions")) or []

        disease_results = []
        for item in suggestions[:3]:
            details = item.get("details") or {}
            treatment_obj = details.get("treatment") or {}
            treatments = []
            for key in ("biological", "chemical", "prevention"):
                for step in (treatment_obj.get(key) or []):
                    if step and step not in treatments:
                        treatments.append(step)

            classification = details.get("classification") or []
            category = classification[0] if classification else "Plant Disease"
            prob = round((item.get("probability") or 0) * 100, 2)
            severity = "high" if prob >= 70 else ("moderate" if prob >= 35 else "low")

            similar_images = []
            for img in (item.get("similar_images") or [])[:4]:
                img_url = img.get("url_small") or img.get("url")
                if img_url:
                    similar_images.append({
                        "url": img_url,
                        "citation": img.get("citation") or "",
                    })

            raw_desc = details.get("description")
            description = (
                raw_desc.get("value") if isinstance(raw_desc, dict) else raw_desc
            ) or "Review treatment guidance and monitor plant health."

            disease_results.append({
                "name": details.get("local_name") or item.get("name") or "Unknown Condition",
                "scientific_name": item.get("name") or "",
                "cause": details.get("cause") or "Pathogenic or environmental stress",
                "category": category,
                "severity": severity,
                "confidence": prob,
                "description": description,
                "common_names": details.get("common_names") or [],
                "treatments": treatments[:6],
                "url": details.get("url") or "",
                "images": similar_images,
            })

        if is_healthy and not disease_results:
            disease_results.append({
                "name": "Healthy Plant Foliage",
                "scientific_name": "Healthy",
                "cause": "No disease pathogens detected",
                "category": "Healthy",
                "severity": "healthy",
                "confidence": is_healthy_prob or 95.0,
                "description": "The analyzed plant photo appears healthy with no significant signs of disease or pest damage.",
                "common_names": [],
                "treatments": ["Continue regular watering, light, and preventive care schedule."],
                "url": "",
                "images": [],
            })

        if not disease_results:
            return jsonify({"error": "No disease matches found."}), 404

        return jsonify({
            "is_healthy": is_healthy,
            "is_healthy_probability": is_healthy_prob,
            "results": disease_results,
        })

    except requests.exceptions.RequestException as e:
        return jsonify({"error": f"Plant.id Disease API request failed: {str(e)}"}), 502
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
