"""Iteration 4 review tests:
- NEW POST /api/budgets/copy-previous
- Monthly reset behavior (other-month budgets do NOT appear in current dashboard)
- Env-driven regression: register -> verify -> login -> JWT -> dashboard
- Dashboard summary fields (balance, allocated_budget, unallocated_balance, balance_after_budget)
- Delete endpoints ownership + 404
"""
import os
import uuid
from datetime import datetime, timezone, timedelta

import pytest
import requests

BASE_URL = os.environ["EXPO_BACKEND_URL"].rstrip("/")


def _register_verify_login():
    s = requests.Session()
    email = f"TEST_{uuid.uuid4().hex[:10]}@example.com"
    password = "Testpass123!"
    r = s.post(f"{BASE_URL}/api/auth/register",
               json={"name": "Iter4 User", "email": email, "password": password}, timeout=30)
    assert r.status_code == 200, r.text
    body = r.json()
    tok = body.get("dev_verification_token")
    assert tok, f"dev_verification_token missing (APP_ENV?): {body}"
    v = s.post(f"{BASE_URL}/api/auth/verify", json={"token": tok}, timeout=30)
    assert v.status_code == 200, v.text
    l = s.post(f"{BASE_URL}/api/auth/login",
               json={"email": email, "password": password}, timeout=30)
    assert l.status_code == 200, l.text
    jwt_tok = l.json()["token"]
    assert jwt_tok.count(".") == 2
    return s, {"Authorization": f"Bearer {jwt_tok}"}, email


@pytest.fixture(scope="module")
def auth():
    return _register_verify_login()


# ---------- auth / env regression ----------
def test_dashboard_requires_bearer():
    r = requests.get(f"{BASE_URL}/api/dashboard", timeout=30)
    assert r.status_code == 401


def test_full_auth_flow(auth):
    s, headers, _ = auth
    d = s.get(f"{BASE_URL}/api/dashboard", headers=headers, timeout=30)
    assert d.status_code == 200
    j = d.json()
    for k in ("balance", "allocated_budget", "unallocated_balance"):
        assert k in j["summary"], f"missing summary.{k}"


# ---------- monthly reset: previous-month budget must NOT surface in dashboard ----------
def test_previous_month_budget_absent_from_dashboard(auth):
    s, headers, _ = auth
    now = datetime.now(timezone.utc)
    prev_month = (now.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
    current_month = now.strftime("%Y-%m")
    cat = f"TEST_PREV_{uuid.uuid4().hex[:6]}"

    r = s.post(f"{BASE_URL}/api/budgets", headers=headers,
               json={"category": cat, "amount": 111111, "month": prev_month}, timeout=30)
    assert r.status_code == 200, r.text
    prev_bid = r.json()["budget_id"]

    d = s.get(f"{BASE_URL}/api/dashboard", headers=headers, timeout=30).json()
    # Only current-month budgets should appear
    for b in d["budgets"]:
        assert b["month"] == current_month
    assert not any(b["budget_id"] == prev_bid for b in d["budgets"]), \
        "previous month budget leaked into current dashboard"

    # cleanup
    s.delete(f"{BASE_URL}/api/budgets/{prev_bid}", headers=headers, timeout=30)


# ---------- NEW copy-previous endpoint ----------
def test_copy_previous_budgets(auth):
    s, headers, _ = auth
    now = datetime.now(timezone.utc)
    prev_month = (now.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
    current_month = now.strftime("%Y-%m")
    cat = f"TEST_COPY_{uuid.uuid4().hex[:6]}"

    # 1. seed a previous-month budget
    r = s.post(f"{BASE_URL}/api/budgets", headers=headers,
               json={"category": cat, "amount": 250000, "month": prev_month}, timeout=30)
    assert r.status_code == 200, r.text
    prev_bid = r.json()["budget_id"]

    # 2. copy
    cp = s.post(f"{BASE_URL}/api/budgets/copy-previous", headers=headers, timeout=30)
    assert cp.status_code == 200, cp.text
    body = cp.json()
    assert "copied" in body and "message" in body
    assert body["copied"] >= 1

    # 3. verify it now shows on current-month dashboard
    d = s.get(f"{BASE_URL}/api/dashboard", headers=headers, timeout=30).json()
    matches = [b for b in d["budgets"] if b["category"] == cat and b["month"] == current_month]
    assert matches, "copied budget not visible in current dashboard"
    copied_bid = matches[0]["budget_id"]
    assert matches[0]["amount"] == 250000

    # 4. calling again must skip duplicates -> copied == 0 for this category
    cp2 = s.post(f"{BASE_URL}/api/budgets/copy-previous", headers=headers, timeout=30)
    assert cp2.status_code == 200
    d2 = s.get(f"{BASE_URL}/api/dashboard", headers=headers, timeout=30).json()
    matches2 = [b for b in d2["budgets"] if b["category"] == cat and b["month"] == current_month]
    assert len(matches2) == 1, "copy-previous created duplicate on second call"

    # cleanup
    s.delete(f"{BASE_URL}/api/budgets/{prev_bid}", headers=headers, timeout=30)
    s.delete(f"{BASE_URL}/api/budgets/{copied_bid}", headers=headers, timeout=30)


# ---------- dashboard arithmetic + balance_after_budget ----------
def test_income_increases_balance_and_budget_math(auth):
    s, headers, _ = auth
    month = datetime.now(timezone.utc).strftime("%Y-%m")
    date = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    d0 = s.get(f"{BASE_URL}/api/dashboard", headers=headers, timeout=30).json()
    baseline = d0["summary"]["balance"]

    tx = s.post(f"{BASE_URL}/api/transactions", headers=headers,
                json={"kind": "income", "amount": 750000, "category": "TEST_Gaji",
                      "note": "iter4", "date": date}, timeout=30)
    assert tx.status_code == 200
    tid = tx.json()["transaction_id"]

    cat = f"TEST_BUD_{uuid.uuid4().hex[:6]}"
    bud = s.post(f"{BASE_URL}/api/budgets", headers=headers,
                 json={"category": cat, "amount": 300000, "month": month}, timeout=30)
    assert bud.status_code == 200
    bid = bud.json()["budget_id"]

    d1 = s.get(f"{BASE_URL}/api/dashboard", headers=headers, timeout=30).json()
    summ = d1["summary"]
    assert summ["balance"] == baseline + 750000
    assert summ["unallocated_balance"] == summ["balance"] - summ["allocated_budget"]

    mine = next(b for b in d1["budgets"] if b["budget_id"] == bid)
    assert mine["balance_after_budget"] == summ["balance"] - mine["amount"]

    # cleanup
    assert s.delete(f"{BASE_URL}/api/transactions/{tid}", headers=headers, timeout=30).status_code == 200
    assert s.delete(f"{BASE_URL}/api/budgets/{bid}", headers=headers, timeout=30).status_code == 200


# ---------- delete 404 semantics ----------
def test_delete_404_semantics(auth):
    s, headers, _ = auth
    assert s.delete(f"{BASE_URL}/api/transactions/nope-{uuid.uuid4().hex}",
                    headers=headers, timeout=30).status_code == 404
    assert s.delete(f"{BASE_URL}/api/budgets/nope-{uuid.uuid4().hex}",
                    headers=headers, timeout=30).status_code == 404
    assert s.delete(f"{BASE_URL}/api/bills/nope-{uuid.uuid4().hex}",
                    headers=headers, timeout=30).status_code == 404


def test_delete_bill_owned_returns_200(auth):
    s, headers, _ = auth
    r = s.post(f"{BASE_URL}/api/bills", headers=headers,
               json={"name": "TEST Bill", "amount": 55555, "due_day": 5}, timeout=30)
    assert r.status_code == 200
    bill_id = r.json()["bill_id"]
    d = s.delete(f"{BASE_URL}/api/bills/{bill_id}", headers=headers, timeout=30)
    assert d.status_code == 200
    # second delete -> 404
    d2 = s.delete(f"{BASE_URL}/api/bills/{bill_id}", headers=headers, timeout=30)
    assert d2.status_code == 404
