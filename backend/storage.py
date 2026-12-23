"""Supabase Storage service for private plant, disease, and profile images."""

import os
import tempfile
import uuid

import requests

BUCKET_IDENTIFICATIONS = "plant-identifications"
BUCKET_DIAGNOSES = "disease-diagnoses"
BUCKET_PROFILES = "user-profiles"

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/heic": "heic",
    "image/avif": "avif",
}

MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_PROFILE_BYTES = 5 * 1024 * 1024  # 5 MB


def _get_supabase_config():
    if not os.environ.get("PYTEST_CURRENT_TEST"):
        try:
            from backend.database import load_project_env

            load_project_env()
        except ImportError:
            try:
                from database import load_project_env

                load_project_env()
            except ImportError:
                pass
    url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    return url, service_key


def is_supabase_storage_configured():
    """Return True when Supabase Storage credentials are configured on the backend."""
    url, service_key = _get_supabase_config()
    return bool(url and service_key)


def validate_image_upload(image_bytes, mimetype, max_bytes=MAX_IMAGE_BYTES):
    """Validate image payload size and MIME type; return canonical file extension."""
    if not image_bytes:
        raise ValueError("Uploaded image is empty.")
    if len(image_bytes) > max_bytes:
        max_mb = round(max_bytes / (1024 * 1024))
        raise ValueError(f"Image exceeds maximum allowed size of {max_mb} MB.")

    normalized_mime = (mimetype or "image/jpeg").split(";")[0].strip().lower()
    if normalized_mime not in ALLOWED_IMAGE_TYPES:
        raise ValueError(
            "Unsupported image type. Allowed formats: JPEG, PNG, WEBP, HEIC, AVIF."
        )
    return ALLOWED_IMAGE_TYPES[normalized_mime], normalized_mime


def upload_image(bucket, image_bytes, mimetype, owner_id=None, local_root=None):
    """Upload an image to a private Supabase Storage bucket (or local fallback).

    Returns a storage reference string (``sb://<bucket>/<object_path>`` when stored
    in Supabase Storage, or a relative ``static/uploads/...`` path locally).
    """
    max_bytes = MAX_PROFILE_BYTES if bucket == BUCKET_PROFILES else MAX_IMAGE_BYTES
    ext, normalized_mime = validate_image_upload(image_bytes, mimetype, max_bytes=max_bytes)

    owner_prefix = str(owner_id) if owner_id is not None else "anonymous"
    object_path = f"{owner_prefix}/{uuid.uuid4().hex}.{ext}"

    supabase_url, service_key = _get_supabase_config()
    if supabase_url and service_key:
        # Write via temp file if streaming/cleanup is needed, then clean up deterministically
        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(delete=False, suffix=f".{ext}") as tmp_file:
                tmp_file.write(image_bytes)
                tmp_path = tmp_file.name

            with open(tmp_path, "rb") as upload_handle:
                upload_url = f"{supabase_url}/storage/v1/object/{bucket}/{object_path}"
                headers = {
                    "Authorization": f"Bearer {service_key}",
                    "apikey": service_key,
                    "Content-Type": normalized_mime,
                    "x-upsert": "false",
                }
                response = requests.post(
                    upload_url, headers=headers, data=upload_handle, timeout=25
                )
                response.raise_for_status()
            return f"sb://{bucket}/{object_path}"
        finally:
            if tmp_path and os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass

    # Local filesystem fallback when Supabase Storage credentials are not configured
    root_dir = local_root or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    target_dir = os.path.join(root_dir, "static", "uploads", bucket, owner_prefix)
    os.makedirs(target_dir, exist_ok=True)
    filename = f"{uuid.uuid4().hex}.{ext}"
    full_path = os.path.join(target_dir, filename)
    with open(full_path, "wb") as handle:
        handle.write(image_bytes)
    return os.path.relpath(full_path, root_dir).replace("\\", "/")


def resolve_image_url(stored_path, expires_in=3600):
    """Return a signed URL for private Supabase objects, or the direct local path."""
    if not stored_path:
        return None

    if stored_path.startswith("sb://"):
        without_scheme = stored_path[5:]
        if "/" not in without_scheme:
            return None
        bucket, object_path = without_scheme.split("/", 1)
        supabase_url, service_key = _get_supabase_config()
        if not (supabase_url and service_key):
            return None
        sign_url = f"{supabase_url}/storage/v1/object/sign/{bucket}/{object_path}"
        headers = {
            "Authorization": f"Bearer {service_key}",
            "apikey": service_key,
            "Content-Type": "application/json",
        }
        try:
            response = requests.post(
                sign_url, headers=headers, json={"expiresIn": expires_in}, timeout=15
            )
            if not response.ok:
                return None
            signed_rel = response.json().get("signedURL") or ""
            if not signed_rel:
                return None
            if signed_rel.startswith("http"):
                return signed_rel
            return f"{supabase_url}/storage/v1{signed_rel}"
        except requests.exceptions.RequestException:
            return None

    return stored_path


def delete_image(stored_path, local_root=None):
    """Remove an uploaded image from Supabase Storage or local uploads."""
    if not stored_path:
        return False

    if stored_path.startswith("sb://"):
        without_scheme = stored_path[5:]
        if "/" not in without_scheme:
            return False
        bucket, object_path = without_scheme.split("/", 1)
        supabase_url, service_key = _get_supabase_config()
        if not (supabase_url and service_key):
            return False
        delete_url = f"{supabase_url}/storage/v1/object/{bucket}/{object_path}"
        headers = {
            "Authorization": f"Bearer {service_key}",
            "apikey": service_key,
        }
        try:
            res = requests.delete(delete_url, headers=headers, timeout=15)
            return res.ok
        except requests.exceptions.RequestException:
            return False

    root_dir = local_root or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    if stored_path.startswith("static/uploads/"):
        full_path = os.path.join(root_dir, stored_path)
        if os.path.isfile(full_path):
            try:
                os.remove(full_path)
                return True
            except OSError:
                return False
    return False
