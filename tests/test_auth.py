"""Authentication, profile update, password change, and phone validation tests."""

from backend.modules import User
from tests.conftest import register_and_get_headers


def test_auth_register_duplicate_login_and_me(client):
    headers, user_data = register_and_get_headers(
        client, "Tanaya", "tanaya@example.com", password="secret123", role="user"
    )
    assert user_data["email"] == "tanaya@example.com"

    db_user = User.query.filter_by(email="tanaya@example.com").first()
    assert db_user is not None
    assert db_user.password != "secret123"

    dup_resp = client.post(
        "/api/auth/register",
        json={"name": "Other", "email": "tanaya@example.com", "password": "secret123"},
    )
    assert dup_resp.status_code == 409

    bad_login = client.post(
        "/api/auth/login",
        json={"email": "tanaya@example.com", "password": "wrongpassword"},
    )
    assert bad_login.status_code == 401

    good_login = client.post(
        "/api/auth/login",
        json={"email": "tanaya@example.com", "password": "secret123", "role": "user"},
    )
    assert good_login.status_code == 200
    assert good_login.get_json()["token"]

    me_resp = client.get("/api/auth/me", headers=headers)
    assert me_resp.status_code == 200
    assert me_resp.get_json()["user"]["email"] == "tanaya@example.com"


def test_auth_forgot_password_resets_and_allows_login(client):
    register_and_get_headers(
        client, "Tanaya", "reset@example.com", password="oldpassword", role="user"
    )

    missing_resp = client.post(
        "/api/auth/forgot-password",
        json={"email": "unknown@example.com", "new_password": "newpassword123"},
    )
    assert missing_resp.status_code == 404

    reset_resp = client.post(
        "/api/auth/forgot-password",
        json={"email": "reset@example.com", "new_password": "newpassword123"},
    )
    assert reset_resp.status_code == 200

    old_login = client.post(
        "/api/auth/login",
        json={"email": "reset@example.com", "password": "oldpassword"},
    )
    assert old_login.status_code == 401

    new_login = client.post(
        "/api/auth/login",
        json={"email": "reset@example.com", "password": "newpassword123"},
    )
    assert new_login.status_code == 200


def test_auth_profile_update_and_change_password(client):
    headers, _ = register_and_get_headers(
        client, "Tanaya", "profile@example.com", password="initial123", role="user"
    )

    update_resp = client.patch(
        "/api/auth/profile",
        headers=headers,
        json={"name": "Tanaya Chhadidar", "phone": "+91 98765 43210"},
    )
    assert update_resp.status_code == 200
    updated_user = update_resp.get_json()["user"]
    assert updated_user["name"] == "Tanaya Chhadidar"
    assert updated_user["phone"] == "+91 98765 43210"

    bad_pwd = client.post(
        "/api/auth/change-password",
        headers=headers,
        json={"current_password": "wrong", "new_password": "updated123"},
    )
    assert bad_pwd.status_code == 401

    good_pwd = client.post(
        "/api/auth/change-password",
        headers=headers,
        json={"current_password": "initial123", "new_password": "updated123"},
    )
    assert good_pwd.status_code == 200

    login_resp = client.post(
        "/api/auth/login",
        json={"email": "profile@example.com", "password": "updated123"},
    )
    assert login_resp.status_code == 200


def test_auth_register_with_phone_and_validation(client):
    bad_resp = client.post(
        "/api/auth/register",
        json={
            "name": "Atharv",
            "email": "atharv_bad@example.com",
            "phone": "123",
            "password": "password123",
            "role": "user",
        },
    )
    assert bad_resp.status_code == 400
    assert "phone" in bad_resp.get_json()["error"].lower()

    ok_resp = client.post(
        "/api/auth/register",
        json={
            "name": "Atharv",
            "email": "atharv@example.com",
            "phone": "+91 9876543210",
            "password": "password123",
            "role": "user",
        },
    )
    assert ok_resp.status_code == 201
    user = ok_resp.get_json()["user"]
    assert user["phone"] == "+91 9876543210"
    token = ok_resp.get_json()["token"]

    me_resp = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_resp.status_code == 200
    assert me_resp.get_json()["user"]["phone"] == "+91 9876543210"
