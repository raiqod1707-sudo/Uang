"""Iteration 3 regression: verify env-driven config (no hardcoded fallbacks) did not break
the core RupiahPulse backend flows requested in the review.
"""
import os
import uuid
from datetime import datetime, timezone

import pytest
import requests

BASE_URL = os.environ["EXPO_BACKEND_URL"].rstrip("/")


# ---------- auth helpers / fixtures ----------
def _register_verify_login(session: requests.Session):
    email = f"TEST_{uuid.uuid4().hex}@example.com"
    password = "Testpass123!"
    reg = session.post(
        f"{BASE_URL}/api/auth/register",
        json={"name": "Iter3 User", "email": email, "password": password},
        timeout=30,
    )
    assert reg.status_code == 200, reg.text
    body = reg.json()
    # dev_verification_token must be present because APP_ENV=development
    assert body.get("dev_verification_token"), body

    ver = session.post(
        f"{BASE_URL}/api/auth/verify",
        json={"token": body["dev_verification_token"]},
        timeout=30,
    )
    assert ver.status_code == 200, ver.text

    login = session.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": email, "password": password},
        timeout=30,
    )
    assert login.status_code == 200, login.text
    token = login.json()["token"]
    assert token and isinstance(token, str) and token.count(".") == 2  # looks like JWT
    return {"email": email, "password": password, "token": token,
            "headers": {"Authorization": f"Bearer {token}"}}


@pytest.fixture(scope="module")
def user():
    s = requests.Session()
    return _register_verify_login(s), s


# ---------- auth tests ----------
def test_register_returns_dev_verification_token(user):
    # implicit: fixture ensures dev_verification_token appears
    u, _ = user
    assert u["token"]


def test_verify_and_login_flow(user):
    u, _ = user
    # Login again to confirm JWT_SECRET (env driven) still verifies
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": u["email"], "password": u["password"]},
        timeout=30,
    )
    assert r.status_code == 200
    data = r.json()
    assert "token" in data and "user" in data
    assert data["user"]["email"] == u["email"]


def test_dashboard_requires_bearer_token():
    r = requests.get(f"{BASE_URL}/api/dashboard", timeout=30)
    assert r.status_code == 401


def test_dashboard_rejects_invalid_token():
    r = requests.get(
        f"{BASE_URL}/api/dashboard",
        headers={"Authorization": "Bearer not-a-real-jwt"},
        timeout=30,
    )
    assert r.status_code == 401


# ---------- dashboard/transactions/budgets flow ----------
def test_full_dashboard_and_budget_computation(user):
    u, s = user
    headers = u["headers"]
    month = datetime.now(timezone.utc).strftime("%Y-%m")
    date = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    # baseline dashboard - required fields must exist
    d0 = s.get(f"{BASE_URL}/api/dashboard", headers=headers, timeout=30)
    assert d0.status_code == 200
    j0 = d0.json()
    assert "summary" in j0
    for key in ("balance", "allocated_budget", "unallocated_balance"):
        assert key in j0["summary"], f"missing summary.{key}"
    baseline_balance = j0["summary"]["balance"]

    # create income tx of 500_000 -> cumulative balance should increase
    tx = s.post(
        f"{BASE_URL}/api/transactions",
        headers=headers,
        json={"kind": "income", "amount": 500000, "category": "TEST Gaji",
              "note": "iter3", "date": date},
        timeout=30,
    )
    assert tx.status_code == 200, tx.text
    tid = tx.json()["transaction_id"]
    assert tid

    # create budget of 200_000 for current month
    bud = s.post(
        f"{BASE_URL}/api/budgets",
        headers=headers,
        json={"category": "TEST Iter3 Cat", "amount": 200000, "month": month},
        timeout=30,
    )
    assert bud.status_code == 200, bud.text
    bid = bud.json()["budget_id"]

    # re-fetch dashboard and validate computations
    d1 = s.get(f"{BASE_URL}/api/dashboard", headers=headers, timeout=30).json()
    summary = d1["summary"]
    assert summary["balance"] == baseline_balance + 500000
    assert summary["allocated_budget"] >= 200000
    assert summary["unallocated_balance"] == summary["balance"] - summary["allocated_budget"]

    my_budget = next(b for b in d1["budgets"] if b["budget_id"] == bid)
    # balance_after_budget must equal cumulative_balance - budget.amount
    assert my_budget["balance_after_budget"] == summary["balance"] - my_budget["amount"]

    # cleanup
    r_del_tx = s.delete(f"{BASE_URL}/api/transactions/{tid}", headers=headers, timeout=30)
    assert r_del_tx.status_code == 200
    r_del_bd = s.delete(f"{BASE_URL}/api/budgets/{bid}", headers=headers, timeout=30)
    assert r_del_bd.status_code == 200

    # verify deletion persisted via dashboard
    d2 = s.get(f"{BASE_URL}/api/dashboard", headers=headers, timeout=30).json()
    assert not any(b["budget_id"] == bid for b in d2["budgets"])
    assert not any(t.get("transaction_id") == tid for t in d2["transactions"])


def test_delete_nonexistent_returns_404(user):
    u, s = user
    headers = u["headers"]
    assert s.delete(f"{BASE_URL}/api/transactions/does-not-exist",
                    headers=headers, timeout=30).status_code == 404
    assert s.delete(f"{BASE_URL}/api/budgets/does-not-exist",
                    headers=headers, timeout=30).status_code == 404
