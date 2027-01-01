"""Admin authorization, credit management, analytics, settings, and contact tests."""

from backend.modules import ContactMessage
from tests.conftest import register_and_get_headers


def test_admin_authorization_and_contact_messages(client):
    assert client.get("/api/admin/overview").status_code == 401

    user_headers, _ = register_and_get_headers(client, "Regular", "reg@example.com", role="user")
    admin_headers, _ = register_and_get_headers(client, "Admin", "admin@example.com", role="admin")

    contact_resp = client.post(
        "/api/contact",
        json={
            "name": "Guest",
            "email": "guest@example.com",
            "topic": "Support",
            "message": "How do I reset reminders?",
        },
    )
    assert contact_resp.status_code == 201
    assert ContactMessage.query.count() == 1

    assert client.get("/api/admin/overview", headers=user_headers).status_code == 403

    admin_resp = client.get("/api/admin/overview", headers=admin_headers)
    assert admin_resp.status_code == 200
    assert admin_resp.get_json()["counts"]["users"] == 2
    assert admin_resp.get_json()["counts"]["contact_messages"] == 1


def test_admin_credit_management_controls_and_unauthorized_access(client):
    assert client.get("/api/admin/analytics").status_code == 401
    assert client.get("/api/admin/credits").status_code == 401

    user_headers, regular_user = register_and_get_headers(client, "Regular", "reg@example.com")
    admin_headers, _ = register_and_get_headers(
        client, "Boss Admin", "boss@example.com", role="admin"
    )
    client.post("/api/auth/logout")

    assert client.get("/api/admin/analytics").status_code == 401
    assert client.get("/api/admin/analytics", headers=user_headers).status_code == 403
    assert client.get("/api/admin/credits", headers=user_headers).status_code == 403
    assert (
        client.patch(
            "/api/admin/settings", headers=user_headers, json={"maintenance_mode": True}
        ).status_code
        == 403
    )

    no_reason = client.post(
        f"/api/admin/credits/{regular_user['id']}/adjust",
        headers=admin_headers,
        json={"operation": "increase", "amount": 2, "reason": ""},
    )
    assert no_reason.status_code == 400

    too_much_deduct = client.post(
        f"/api/admin/credits/{regular_user['id']}/adjust",
        headers=admin_headers,
        json={"operation": "decrease", "amount": 99, "reason": "Test overdraft guard"},
    )
    assert too_much_deduct.status_code == 400

    bonus_resp = client.post(
        f"/api/admin/credits/{regular_user['id']}/adjust",
        headers=admin_headers,
        json={"operation": "bonus", "amount": 4, "reason": "Beta tester bonus"},
    )
    assert bonus_resp.status_code == 200
    assert bonus_resp.get_json()["credits"]["bonus_credits"] == 4
    assert bonus_resp.get_json()["credits"]["remaining"] == 14

    limit_resp = client.patch(
        f"/api/admin/credits/{regular_user['id']}/limit",
        headers=admin_headers,
        json={"weekly_credit_limit": 15, "reason": "Power user tier"},
    )
    assert limit_resp.status_code == 200
    assert limit_resp.get_json()["credits"]["weekly_limit"] == 15

    susp_resp = client.patch(
        f"/api/admin/users/{regular_user['id']}/status",
        headers=admin_headers,
        json={"account_status": "suspended", "reason": "Abuse check"},
    )
    assert susp_resp.status_code == 200
    assert client.get("/api/auth/me", headers=user_headers).status_code == 403
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "reg@example.com", "password": "password123"},
        ).status_code
        == 403
    )

    assert (
        client.patch(
            f"/api/admin/users/{regular_user['id']}/status",
            headers=admin_headers,
            json={"account_status": "active", "reason": "Cleared"},
        ).status_code
        == 200
    )

    ann_resp = client.post(
        "/api/admin/announcements",
        headers=admin_headers,
        json={"title": "Weekly Reset", "message": "Every Monday 12:00 AM IST", "level": "info"},
    )
    assert ann_resp.status_code == 201
    assert len(client.get("/api/system/status").get_json()["announcements"]) == 1

    maint_resp = client.patch(
        "/api/admin/settings",
        headers=admin_headers,
        json={"maintenance_mode": True, "default_weekly_credits": 12},
    )
    assert maint_resp.status_code == 200
    assert client.post("/identify", headers=user_headers).status_code == 503
    client.patch("/api/admin/settings", headers=admin_headers, json={"maintenance_mode": False})

    analytics = client.get("/api/admin/analytics", headers=admin_headers)
    assert analytics.status_code == 200
    assert analytics.get_json()["users"]["total"] == 2

    csv_resp = client.get("/api/admin/export/users", headers=admin_headers)
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.content_type
    assert "reg@example.com" in csv_resp.get_data(as_text=True)

    audit_resp = client.get("/api/admin/audit-logs", headers=admin_headers)
    assert audit_resp.status_code == 200
    assert len(audit_resp.get_json()["logs"]) >= 5
