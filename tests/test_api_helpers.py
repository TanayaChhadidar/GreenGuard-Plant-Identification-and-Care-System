"""Unit tests for backend helper functions across auth, routes, admin, and storage."""

import pytest

from backend.admin_routes import _parse_bool
from backend.api_routes import _parse_confidence, _validate_phone
from backend.auth import hash_password, verify_auth_token, verify_password
from backend.storage import MAX_IMAGE_BYTES, validate_image_upload


def test_password_hashing_and_verification():
    hashed = hash_password("botanical-secret")
    assert hashed != "botanical-secret"
    assert verify_password(hashed, "botanical-secret") is True
    assert verify_password(hashed, "wrong") is False
    assert verify_password(hashed, "") is False
    assert verify_password(None, "botanical-secret") is False


def test_verify_auth_token_rejects_empty_and_malformed(client):
    with client.application.app_context():
        assert verify_auth_token("") is None
        assert verify_auth_token("not-a-valid-token") is None


def test_validate_phone_accepts_valid_and_rejects_invalid():
    assert _validate_phone("") == (None, None)
    assert _validate_phone(None) == (None, None)
    assert _validate_phone("+91 98765 43210") == ("+91 98765 43210", None)
    cleaned, err = _validate_phone("12345")
    assert cleaned is None
    assert "phone" in err.lower()
    cleaned_alpha, err_alpha = _validate_phone("98765abcde")
    assert cleaned_alpha is None
    assert err_alpha is not None


def test_parse_confidence_handles_empty_and_invalid():
    assert _parse_confidence(None) is None
    assert _parse_confidence("") is None
    assert _parse_confidence("undefined") is None
    assert _parse_confidence("bad") is None
    assert _parse_confidence("91.25") == 91.25


def test_parse_bool_handles_strings_and_primitives():
    assert _parse_bool(True) is True
    assert _parse_bool(False) is False
    assert _parse_bool("false", default=True) is False
    assert _parse_bool("0", default=True) is False
    assert _parse_bool("yes") is True
    assert _parse_bool("1") is True
    assert _parse_bool("unknown", default=False) is False


def test_validate_image_upload_checks_size_and_mime():
    ext, mime = validate_image_upload(b"jpeg-data", "image/jpg; charset=binary")
    assert ext == "jpg"
    assert mime == "image/jpg"

    with pytest.raises(ValueError, match="empty"):
        validate_image_upload(b"", "image/jpeg")

    with pytest.raises(ValueError, match="maximum"):
        validate_image_upload(b"x" * (MAX_IMAGE_BYTES + 1), "image/jpeg")

    with pytest.raises(ValueError, match="Unsupported"):
        validate_image_upload(b"svg-data", "image/svg+xml")
