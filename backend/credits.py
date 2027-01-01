"""Weekly Identification Credits engine, atomic reservations, IST resets, telemetry, and audit helpers."""

import json
import uuid
from datetime import timedelta, timezone

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

try:
    from backend.modules import (
        AdminAuditLog,
        ApiUsageLog,
        CreditTransaction,
        SystemSettings,
        User,
        db,
        utcnow,
    )
except ImportError:
    from modules import (
        AdminAuditLog,
        ApiUsageLog,
        CreditTransaction,
        SystemSettings,
        User,
        db,
        utcnow,
    )

IST_TZ = timezone(timedelta(hours=5, minutes=30), name="IST")
DEFAULT_WEEKLY_CREDITS = 10


def _ensure_utc(dt):
    """Normalize naive or aware datetime to UTC."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def get_next_monday_ist_utc(reference_utc=None):
    """Return the next Monday 00:00:00 IST converted to a UTC datetime."""
    now_utc = _ensure_utc(reference_utc) or utcnow()
    now_ist = now_utc.astimezone(IST_TZ)
    days_until_next_monday = 7 - now_ist.weekday()
    next_monday_ist = (now_ist + timedelta(days=days_until_next_monday)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    return next_monday_ist.astimezone(timezone.utc)


def get_system_settings():
    """Return singleton SystemSettings row (id=1), creating defaults if missing."""
    settings = db.session.get(SystemSettings, 1)
    if settings is None:
        settings = SystemSettings(
            id=1,
            default_weekly_credits=DEFAULT_WEEKLY_CREDITS,
            maintenance_mode=False,
            maintenance_message="GreenGuard is undergoing scheduled maintenance. Please check back shortly.",
        )
        db.session.add(settings)
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            settings = db.session.get(SystemSettings, 1)
    return settings


def get_effective_weekly_limit(user, settings=None):
    """Return a user's assigned weekly limit (individual override or global default)."""
    if user.weekly_credit_limit is not None:
        return max(0, int(user.weekly_credit_limit))
    cfg = settings or get_system_settings()
    return max(0, int(cfg.default_weekly_credits))


def sync_user_weekly_credits_if_due(user, now_utc=None, settings=None):
    """Reset weekly base credits and expire bonus credits when Monday 12:00 AM IST has passed."""
    ref_utc = _ensure_utc(now_utc) or utcnow()
    cfg = settings or get_system_settings()
    assigned_limit = get_effective_weekly_limit(user, cfg)
    next_reset = _ensure_utc(user.next_credit_reset_at)

    if next_reset is None:
        user.next_credit_reset_at = get_next_monday_ist_utc(ref_utc)
        if user.credits_remaining is None:
            user.credits_remaining = assigned_limit
        if user.bonus_credits is None:
            user.bonus_credits = 0
        db.session.commit()
        return False

    if ref_utc < next_reset:
        return False

    prev_total = max(0, int(user.credits_remaining or 0)) + max(0, int(user.bonus_credits or 0))
    user.credits_remaining = assigned_limit
    user.bonus_credits = 0
    user.next_credit_reset_at = get_next_monday_ist_utc(ref_utc)

    tx = CreditTransaction(
        user_id=user.id,
        action="weekly_reset",
        service="system",
        amount=assigned_limit - prev_total,
        source_bucket="base",
        balance_after=assigned_limit,
        status="completed",
        reason="Weekly Monday 12:00 AM IST reset (unused and temporary bonus credits expired)",
    )
    db.session.add(tx)
    db.session.commit()
    return True


def serialize_credits(user, settings=None):
    """Serialize a user's Identification Credits state cleanly for UI and APIs."""
    cfg = settings or get_system_settings()
    weekly_limit = get_effective_weekly_limit(user, cfg)
    base_rem = max(0, int(user.credits_remaining or 0))
    bonus_rem = max(0, int(user.bonus_credits or 0))
    total_rem = base_rem + bonus_rem
    next_reset = _ensure_utc(user.next_credit_reset_at) or get_next_monday_ist_utc()
    next_reset_ist = next_reset.astimezone(IST_TZ)

    return {
        "remaining": total_rem,
        "base_remaining": base_rem,
        "bonus_credits": bonus_rem,
        "weekly_limit": weekly_limit,
        "custom_limit": user.weekly_credit_limit,
        "default_limit": int(cfg.default_weekly_credits),
        "total_capacity": max(weekly_limit, total_rem),
        "next_reset_at": next_reset.isoformat(),
        "next_reset_ist_label": next_reset_ist.strftime("%a, %d %b %Y · 12:00 AM IST"),
        "exhausted": total_rem <= 0,
        "account_status": (user.account_status or "active").lower(),
        "maintenance_mode": bool(cfg.maintenance_mode),
        "maintenance_message": cfg.maintenance_message,
    }


def reserve_credit(user_id, service):
    """Atomically reserve 1 Identification Credit before calling an external AI API.

    Returns ``(tx_id, None)`` on success or ``(None, error_code)`` where
    ``error_code`` is ``'not_found'``, ``'suspended'``, or ``'exhausted'``.
    """
    user = db.session.get(User, user_id)
    if user is None:
        return None, "not_found"

    sync_user_weekly_credits_if_due(user)

    if (user.account_status or "active").lower() != "active":
        return None, "suspended"

    now = utcnow()
    bucket = None

    bonus_res = db.session.execute(
        text(
            "UPDATE users SET bonus_credits = bonus_credits - 1, updated_at = :now "
            "WHERE id = :uid AND account_status = 'active' AND bonus_credits >= 1"
        ),
        {"uid": user_id, "now": now},
    )
    if bonus_res.rowcount == 1:
        bucket = "bonus"
    else:
        base_res = db.session.execute(
            text(
                "UPDATE users SET credits_remaining = credits_remaining - 1, updated_at = :now "
                "WHERE id = :uid AND account_status = 'active' AND credits_remaining >= 1"
            ),
            {"uid": user_id, "now": now},
        )
        if base_res.rowcount == 1:
            bucket = "base"

    if bucket is None:
        db.session.rollback()
        return None, "exhausted"

    db.session.expire(user)
    refreshed = db.session.get(User, user_id)
    bal = max(0, int(refreshed.credits_remaining or 0)) + max(0, int(refreshed.bonus_credits or 0))

    tx = CreditTransaction(
        user_id=user_id,
        action="reserve",
        service=service,
        amount=-1,
        source_bucket=bucket,
        balance_after=bal,
        status="reserved",
        reservation_key=uuid.uuid4().hex,
        reason=f"Reserved 1 Identification Credit for {service}",
    )
    db.session.add(tx)
    db.session.commit()
    return tx.id, None


def commit_credit_reservation(tx_id):
    """Finalize a reserved credit deduction idempotently after a successful identification."""
    if not tx_id:
        return False
    res = db.session.execute(
        text(
            "UPDATE credit_transactions SET status = 'committed', action = 'deduct' "
            "WHERE id = :tid AND status = 'reserved'"
        ),
        {"tid": tx_id},
    )
    db.session.commit()
    return res.rowcount == 1


def release_credit_reservation(tx_id, reason="Request failed before completion"):
    """Atomically release a reserved credit back to the user on API or validation failure."""
    if not tx_id:
        return False

    # Clear any aborted caller transaction (e.g. failed commit) before releasing the reservation.
    db.session.rollback()

    tx = db.session.get(CreditTransaction, tx_id)
    if tx is None or tx.status != "reserved":
        return False

    res = db.session.execute(
        text(
            "UPDATE credit_transactions SET status = 'released', action = 'release', reason = :reason "
            "WHERE id = :tid AND status = 'reserved'"
        ),
        {"tid": tx_id, "reason": str(reason or "Released reserved credit")[:500]},
    )
    if res.rowcount != 1:
        db.session.rollback()
        return False

    col = "bonus_credits" if tx.source_bucket == "bonus" else "credits_remaining"
    db.session.execute(
        text(f"UPDATE users SET {col} = {col} + 1, updated_at = :now WHERE id = :uid"),
        {"uid": tx.user_id, "now": utcnow()},
    )
    db.session.commit()
    db.session.expire_all()
    return True


def adjust_user_credits(user, admin_id, operation, amount, reason):
    """Apply an audited admin credit adjustment while preventing negative balances."""
    sync_user_weekly_credits_if_due(user)
    clean_op = str(operation or "").strip().lower()
    clean_reason = str(reason or "").strip()
    if len(clean_reason) < 3:
        raise ValueError("A clear reason (at least 3 characters) is required for credit adjustments.")

    cfg = get_system_settings()
    assigned_limit = get_effective_weekly_limit(user, cfg)
    base_before = max(0, int(user.credits_remaining or 0))
    bonus_before = max(0, int(user.bonus_credits or 0))
    total_before = base_before + bonus_before

    if clean_op == "reset":
        user.credits_remaining = assigned_limit
        user.bonus_credits = 0
        delta = assigned_limit - total_before
        bucket = "base"
        action = "weekly_reset"
    else:
        try:
            qty = int(amount)
        except (TypeError, ValueError) as exc:
            raise ValueError("Credit adjustment amount must be a positive whole number.") from exc
        if qty <= 0:
            raise ValueError("Credit adjustment amount must be greater than 0.")

        if clean_op == "increase":
            user.credits_remaining = base_before + qty
            delta = qty
            bucket = "base"
            action = "admin_adjust"
        elif clean_op == "bonus":
            user.bonus_credits = bonus_before + qty
            delta = qty
            bucket = "bonus"
            action = "bonus_grant"
        elif clean_op == "decrease":
            if qty > total_before:
                raise ValueError(
                    f"Cannot deduct {qty} credits: user only has {total_before} remaining."
                )
            from_bonus = min(bonus_before, qty)
            from_base = qty - from_bonus
            user.bonus_credits = bonus_before - from_bonus
            user.credits_remaining = base_before - from_base
            delta = -qty
            if from_bonus > 0 and from_base > 0:
                bucket = "mixed"
            elif from_bonus > 0:
                bucket = "bonus"
            else:
                bucket = "base"
            action = "admin_adjust"
        else:
            raise ValueError("Operation must be 'increase', 'decrease', 'bonus', or 'reset'.")

    total_after = int(user.credits_remaining) + int(user.bonus_credits)
    tx = CreditTransaction(
        user_id=user.id,
        admin_id=admin_id,
        action=action,
        service="admin",
        amount=delta,
        source_bucket=bucket,
        balance_after=total_after,
        status="completed",
        reason=clean_reason,
    )
    db.session.add(tx)
    record_admin_audit(
        admin_id=admin_id,
        action=f"credits.{clean_op}",
        target_type="user",
        target_id=user.id,
        details={
            "operation": clean_op,
            "delta": delta,
            "balance_after": total_after,
            "reason": clean_reason,
        },
        commit=False,
    )
    db.session.commit()
    return tx


def reset_all_users_weekly_credits(admin_id=None, reason="Weekly Monday 12:00 AM IST reset"):
    """Reset every user's credits to their assigned weekly limit and expire bonus credits."""
    cfg = get_system_settings()
    next_reset = get_next_monday_ist_utc()
    users = User.query.all()
    for u in users:
        target = get_effective_weekly_limit(u, cfg)
        prev_total = max(0, int(u.credits_remaining or 0)) + max(0, int(u.bonus_credits or 0))
        u.credits_remaining = target
        u.bonus_credits = 0
        u.next_credit_reset_at = next_reset
        db.session.add(
            CreditTransaction(
                user_id=u.id,
                admin_id=admin_id,
                action="weekly_reset",
                service="admin" if admin_id else "system",
                amount=target - prev_total,
                source_bucket="base",
                balance_after=target,
                status="completed",
                reason=reason,
            )
        )
    if admin_id is not None:
        record_admin_audit(
            admin_id=admin_id,
            action="credits.reset_all",
            target_type="system",
            target_id="all_users",
            details={"users_reset": len(users), "reason": reason},
            commit=False,
        )
    db.session.commit()
    return len(users)


def record_api_usage(
    user_id,
    endpoint,
    provider,
    http_status,
    success,
    credit_deducted,
    latency_ms=None,
    error_message=None,
):
    """Persist an ApiUsageLog telemetry record without failing the parent request."""
    try:
        log = ApiUsageLog(
            user_id=user_id,
            endpoint=endpoint[:50],
            provider=provider[:40],
            http_status=int(http_status),
            success=bool(success),
            credit_deducted=bool(credit_deducted),
            latency_ms=int(latency_ms) if latency_ms is not None else None,
            error_message=str(error_message)[:500] if error_message else None,
        )
        db.session.add(log)
        db.session.commit()
    except Exception:
        db.session.rollback()


def record_admin_audit(admin_id, action, target_type, target_id=None, details=None, commit=True):
    """Record an administrative action in admin_audit_logs."""
    serialized = None
    if details is not None:
        serialized = details if isinstance(details, str) else json.dumps(details, default=str)
    entry = AdminAuditLog(
        admin_id=admin_id,
        action=action[:80],
        target_type=target_type[:50],
        target_id=str(target_id) if target_id is not None else None,
        details=serialized,
    )
    db.session.add(entry)
    if commit:
        db.session.commit()
    return entry
