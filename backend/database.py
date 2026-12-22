"""Database configuration, Supabase SSL/pooler helpers, and error handling."""

import os
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from flask import jsonify
from sqlalchemy import text
from sqlalchemy.exc import OperationalError, SQLAlchemyError

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


def build_database_uri(raw_url=None, root_dir=None):
    """Build a SQLAlchemy-compatible database URI with SSL for Supabase PostgreSQL.

    Normalizes legacy ``postgres://`` schemes to ``postgresql://`` and enforces
    ``sslmode=require`` on non-local PostgreSQL connections (including Supabase
    Session Pooler hosts) when not already specified.
    """
    url = (raw_url if raw_url is not None else os.environ.get("DATABASE_URL", "")).strip()

    if not url:
        base_dir = root_dir or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        return f"sqlite:///{os.path.join(base_dir, 'plant_system.db')}"

    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql://", 1)

    parsed = urlparse(url)
    if parsed.scheme.startswith("postgresql"):
        host = (parsed.hostname or "").lower()
        query_params = dict(parse_qsl(parsed.query, keep_blank_values=True))
        if host and host not in LOCAL_HOSTS and "sslmode" not in query_params:
            query_params["sslmode"] = "require"
            parsed = parsed._replace(query=urlencode(query_params))
            url = urlunparse(parsed)

    return url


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
