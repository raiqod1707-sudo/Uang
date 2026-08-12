"""Iteration 5 backend tests: PUT /transactions/{id}, /register-push route,
   scheduler startup, and regression on auth+dashboard+copy-previous."""
import os, uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL", "https://money-vault-87.preview.emergentagent.com").rstrip("/") + "/api"


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def user_ctx(session):
    """Register -> verify -> login. Returns (token, user_id, email)."""
    email = f"TEST_it5_{uuid.uuid4().hex[:8]}@ex.com"
    r = session.post(f"{BASE_URL}/auth/register", json={"name": "TEST it5", "email": email, "password": "password123"})
    assert r.status_code == 200, r.text
    token = r.json().get("dev_verification_token")
    assert token
    r = session.post(f"{BASE_URL}/auth/verify", json={"token": token})
    assert r.status_code == 200
    r = session.post(f"{BASE_URL}/auth/login", json={"email": email, "password": "password123"})
    assert r.status_code == 200
    body = r.json()
    return {"token": body["token"], "user_id": body["user"]["user_id"], "email": email}


def auth(user_ctx):
    return {"Authorization": f"Bearer {user_ctx['token']}"}


# --- Scheduler / root ---
class TestRoot:
    def test_root_ok(self, session):
        r = session.get(f"{BASE_URL}/")
        assert r.status_code == 200
        assert "aktif" in r.json().get("message", "").lower()


# --- Regression: auth + dashboard ---
class TestAuthDashboardRegression:
    def test_dashboard_shape(self, session, user_ctx):
        r = session.get(f"{BASE_URL}/dashboard", headers=auth(user_ctx))
        assert r.status_code == 200
        data = r.json()
        for k in ("transactions", "positions", "bills", "budgets", "summary", "previous_month", "alerts"):
            assert k in data
        for k in ("income", "expense", "balance", "allocated_budget", "unallocated_balance", "month_expense", "limit", "limit_percent"):
            assert k in data["summary"]


# --- PUT /transactions/{id} ---
class TestUpdateTransaction:
    def test_put_updates_owned_transaction(self, session, user_ctx):
        # Create
        payload = {"kind": "expense", "amount": 25000, "category": "Makan", "note": "n1", "date": "2026-01-15"}
        r = session.post(f"{BASE_URL}/transactions", json=payload, headers=auth(user_ctx))
        assert r.status_code == 200, r.text
        tx = r.json()
        tid = tx["transaction_id"]

        # Update
        new_payload = {"kind": "income", "amount": 77777, "category": "Bonus", "note": "updated", "date": "2026-01-20"}
        r = session.put(f"{BASE_URL}/transactions/{tid}", json=new_payload, headers=auth(user_ctx))
        assert r.status_code == 200, r.text
        updated = r.json()
        assert updated["transaction_id"] == tid
        assert updated["amount"] == 77777
        assert updated["category"] == "Bonus"
        assert updated["kind"] == "income"
        assert updated["note"] == "updated"
        assert updated["date"] == "2026-01-20"
        assert "_id" not in updated

        # Verify via GET dashboard
        r = session.get(f"{BASE_URL}/dashboard", headers=auth(user_ctx))
        found = next((x for x in r.json()["transactions"] if x["transaction_id"] == tid), None)
        assert found is not None
        assert found["amount"] == 77777 and found["category"] == "Bonus"

        # Cleanup
        session.delete(f"{BASE_URL}/transactions/{tid}", headers=auth(user_ctx))

    def test_put_nonexistent_returns_404(self, session, user_ctx):
        r = session.put(f"{BASE_URL}/transactions/{uuid.uuid4()}",
                        json={"kind": "expense", "amount": 10, "category": "X", "note": "", "date": "2026-01-01"},
                        headers=auth(user_ctx))
        assert r.status_code == 404

    def test_put_other_user_tx_returns_404(self, session, user_ctx):
        # Create tx under user A
        r = session.post(f"{BASE_URL}/transactions",
                         json={"kind": "expense", "amount": 1000, "category": "A", "note": "", "date": "2026-01-10"},
                         headers=auth(user_ctx))
        assert r.status_code == 200
        tid = r.json()["transaction_id"]

        # New user B
        email = f"TEST_it5b_{uuid.uuid4().hex[:8]}@ex.com"
        reg = session.post(f"{BASE_URL}/auth/register", json={"name": "TEST User B", "email": email, "password": "password123"})
        assert reg.status_code == 200, reg.text
        rr = reg.json()
        assert rr.get("dev_verification_token"), f"missing token: {rr}"
        vr = session.post(f"{BASE_URL}/auth/verify", json={"token": rr["dev_verification_token"]})
        assert vr.status_code == 200, vr.text
        lr = session.post(f"{BASE_URL}/auth/login", json={"email": email, "password": "password123"})
        assert lr.status_code == 200, lr.text
        b_token = lr.json()["token"]

        r = session.put(f"{BASE_URL}/transactions/{tid}",
                        json={"kind": "expense", "amount": 5, "category": "hack", "note": "", "date": "2026-01-10"},
                        headers={"Authorization": f"Bearer {b_token}"})
        assert r.status_code == 404

        # Cleanup
        session.delete(f"{BASE_URL}/transactions/{tid}", headers=auth(user_ctx))


# --- /register-push route exists ---
class TestRegisterPush:
    def test_body_validation_422(self, session):
        r = session.post(f"{BASE_URL}/register-push", json={"user_id": "x"})  # missing fields
        assert r.status_code == 422, r.text

    def test_placeholder_key_returns_500(self, session, user_ctx):
        r = session.post(f"{BASE_URL}/register-push",
                         json={"user_id": user_ctx["user_id"], "platform": "ios", "device_token": "ExponentPushToken[abc]"})
        # In preview, EMERGENT_PUSH_KEY=placeholder -> upstream 401 -> 500. Also accept 502.
        assert r.status_code in (500, 502, 201), f"unexpected {r.status_code}: {r.text}"


# --- copy-previous still works ---
class TestCopyPreviousRegression:
    def test_copy_previous_returns_shape(self, session, user_ctx):
        r = session.post(f"{BASE_URL}/budgets/copy-previous", headers=auth(user_ctx))
        assert r.status_code == 200
        body = r.json()
        assert "copied" in body and "message" in body
