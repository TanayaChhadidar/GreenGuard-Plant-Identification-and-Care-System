"""Authentication helpers, password hashing, signed tokens, and RBAC decorators."""

from functools import wraps

from flask import current_app, g, jsonify, request
from flask_login import current_user
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash

try:
    from backend.modules import User, db
except ImportError:
    from modules import User, db

ALLOWED_ROLES = {"user", "botanist", "admin"}
TOKEN_SALT = "greenguard-auth-token"
TOKEN_MAX_AGE_SECONDS = 60 * 60 * 24 * 7  # 7 days


def hash_password(raw_password):
    """Hash a plaintext password using Werkzeug's salted hash."""
    return generate_password_hash(raw_password)


def verify_password(password_hash, raw_password):
    """Verify a plaintext password against a stored Werkzeug hash."""
    if not password_hash or not raw_password:
        return False
    return check_password_hash(password_hash, raw_password)


def _get_serializer():
    return URLSafeTimedSerializer(current_app.secret_key, salt=TOKEN_SALT)


def generate_auth_token(user):
    """Create a signed, time-limited bearer token for cross-origin API calls."""
    serializer = _get_serializer()
    return serializer.dumps({"uid": user.id, "role": user.role})


def verify_auth_token(token):
    """Decode and validate a signed bearer token; return User or None."""
    if not token:
        return None
    serializer = _get_serializer()
    try:
        payload = serializer.loads(token, max_age=TOKEN_MAX_AGE_SECONDS)
    except (BadSignature, SignatureExpired):
        return None
    user_id = payload.get("uid")
    if not user_id:
        return None
    return db.session.get(User, int(user_id))


def get_authenticated_user():
    """Return the authenticated User from Bearer token or Flask-Login session."""
    auth_header = request.headers.get("Authorization", "").strip()
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        user = verify_auth_token(token)
        if user is not None:
            return user

    if current_user and getattr(current_user, "is_authenticated", False):
        return current_user

    return None


def auth_required(view_func):
    """Require a valid active authenticated user (Bearer token or session cookie)."""

    @wraps(view_func)
    def wrapped(*args, **kwargs):
        user = get_authenticated_user()
        if user is None:
            return jsonify({"error": "Authentication required. Please sign in."}), 401
        if (getattr(user, "account_status", None) or "active").lower() != "active":
            return jsonify({"error": "Your account is suspended. Please contact an administrator."}), 403
        g.current_user = user
        return view_func(*args, **kwargs)

    return wrapped


def admin_required(view_func):
    """Require an active authenticated user with the 'admin' role."""

    @wraps(view_func)
    def wrapped(*args, **kwargs):
        user = get_authenticated_user()
        if user is None:
            return jsonify({"error": "Authentication required. Please sign in."}), 401
        if (getattr(user, "account_status", None) or "active").lower() != "active":
            return jsonify({"error": "Your account is suspended. Please contact an administrator."}), 403
        if (user.role or "").lower() != "admin":
            return jsonify({"error": "Administrator access required."}), 403
        g.current_user = user
        return view_func(*args, **kwargs)

    return wrapped


def serialize_user(user, profile_image_url=None):
    """Serialize a User record safely without exposing password hashes."""
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "phone": user.phone,
        "role": user.role,
        "account_status": (getattr(user, "account_status", None) or "active").lower(),
        "weekly_credit_limit": getattr(user, "weekly_credit_limit", None),
        "credits_remaining": max(0, int(getattr(user, "credits_remaining", 10) or 0)),
        "bonus_credits": max(0, int(getattr(user, "bonus_credits", 0) or 0)),
        "profile_image_url": profile_image_url,
        "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }
