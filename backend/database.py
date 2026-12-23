"""Database configuration, root .env loading, Supabase SSL/pooler helpers, and error handling."""

import os
from urllib.parse import parse_qsl, quote, unquote, urlencode, urlparse, urlunparse

from flask import jsonify
from sqlalchemy import text
from sqlalchemy.exc import OperationalError, SQLAlchemyError

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


def get_project_root(root_dir=None):
    """Return the absolute project root directory."""
    if root_dir:
        return os.path.abspath(root_dir)
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_project_env(root_dir=None):
    """Load root .env into os.environ for missing or empty variables without overwriting non-empty ones."""
    env_path = os.path.join(get_project_root(root_dir), ".env")
    if not os.path.isfile(env_path):
        return False

    parsed_items = {}
    try:
        from dotenv import dotenv_values

        parsed_items = {k: v for k, v in dotenv_values(env_path).items() if k and v is not None}
    except ImportError:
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
    return True


def is_production_environment():
    """Return True when running in a production deployment environment."""
    return bool(
        os.environ.get("RENDER")
        or os.environ.get("FLASK_ENV", "").strip().lower() == "production"
        or os.environ.get("ENVIRONMENT", "").strip().lower() == "production"
        or os.environ.get("REQUIRE_DATABASE_URL", "").strip() == "1"
    )


def _normalize_postgres_url(url):
    """Normalize postgres:// scheme, safely encode password special chars, and validate structure."""
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql://", 1)

    scheme, sep, rest = url.partition("://")
    if not sep or not rest:
        raise ValueError("Invalid PostgreSQL DATABASE_URL format.")

    authority, slash, tail = rest.partition("/")
    if "@" in authority:
        userinfo, hostport = authority.rsplit("@", 1)
        if ":" in userinfo:
            user, raw_password = userinfo.split(":", 1)
            encoded_password = quote(unquote(raw_password), safe="")
            authority = f"{user}:{encoded_password}@{hostport}"

    normalized = f"{scheme}://{authority}{slash}{tail}"
    parsed = urlparse(normalized)
    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError("Invalid port in PostgreSQL DATABASE_URL.") from exc

    if not parsed.hostname:
        raise ValueError("PostgreSQL DATABASE_URL is missing a valid database host.")
    if port is not None and not (1 <= port <= 65535):
        raise ValueError("PostgreSQL DATABASE_URL port is out of range.")

    host = parsed.hostname.lower()
    query_params = dict(parse_qsl(parsed.query, keep_blank_values=True))
    if host not in LOCAL_HOSTS and "sslmode" not in query_params:
        query_params["sslmode"] = "require"
        parsed = parsed._replace(query=urlencode(query_params))
        normalized = urlunparse(parsed)

    return normalized


def build_database_uri(raw_url=None, root_dir=None):
    """Build a SQLAlchemy-compatible database URI with SSL for Supabase PostgreSQL.

    Normalizes legacy ``postgres://`` schemes to ``postgresql://``, enforces
    ``sslmode=require`` on non-local PostgreSQL connections (including Supabase
    Session Pooler hosts), requires ``DATABASE_URL`` in production, and never
    silently falls back to SQLite when a database URI is provided or malformed.
    """
    if raw_url is None and not os.environ.get("PYTEST_CURRENT_TEST"):
        load_project_env(root_dir=root_dir)

    url = (raw_url if raw_url is not None else os.environ.get("DATABASE_URL", "")).strip()

    if not url:
        if is_production_environment() and not os.environ.get("PYTEST_CURRENT_TEST"):
            raise RuntimeError(
                "DATABASE_URL is required in production and cannot fall back to SQLite."
            )
        base_dir = get_project_root(root_dir)
        return f"sqlite:///{os.path.join(base_dir, 'plant_system.db')}"

    if url.startswith(("postgres://", "postgresql://", "postgresql+")):
        return _normalize_postgres_url(url)

    if url.startswith("sqlite:///"):
        return url

    raise ValueError(
        "Unsupported DATABASE_URL scheme. Expected a PostgreSQL connection URI."
    )


def build_engine_options(database_uri):
    """Return SQLAlchemy engine pooling options suited to Supabase Session Pooler."""
    if database_uri.startswith("postgresql"):
        return {
            "pool_pre_ping": True,
            "pool_recycle": 300,
            "pool_size": 5,
            "max_overflow": 10,
        }
    return {"pool_pre_ping": True}


def check_database_connection(db):
    """Run ``SELECT 1`` against the configured database and report status safely."""
    dialect = db.engine.dialect.name
    try:
        db.session.execute(text("SELECT 1"))
        return True, dialect, None
    except SQLAlchemyError as exc:
        db.session.rollback()
        return False, dialect, str(exc.__class__.__name__)


def register_db_error_handlers(app, db):
    """Return clean JSON responses on database connection or query failures."""

    @app.errorhandler(OperationalError)
    def handle_db_operational_error(_exc):
        db.session.rollback()
        return jsonify({
            "error": "Database connection unavailable. Please verify DATABASE_URL and try again."
        }), 503

    @app.errorhandler(SQLAlchemyError)
    def handle_db_error(_exc):
        db.session.rollback()
        return jsonify({"error": "A database error occurred while processing the request."}), 500
