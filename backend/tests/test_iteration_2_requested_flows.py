import os, uuid
from datetime import datetime, timezone
import pytest, requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")

@pytest.fixture(scope="module")
def users():
    out = []
    for name in ("Alpha", "Beta"):
        s = requests.Session(); email = f"TEST_{uuid.uuid4().hex}@example.com"; password = "Testpass123!"
        r = s.post(f"{BASE_URL}/api/auth/register", json={"name": name, "email": email, "password": password})
        assert r.status_code == 200 and r.json().get("dev_verification_token")
        assert s.post(f"{BASE_URL}/api/auth/verify", json={"token": r.json()["dev_verification_token"]}).status_code == 200
        r = s.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": password})
        assert r.status_code == 200
        out.append((s, {"Authorization": f"Bearer {r.json()['token']}"}))
    return out

def test_budget_remaining_and_delete_isolation(users):
    (a, ha), (b, hb) = users
    month = datetime.now(timezone.utc).strftime("%Y-%m")
    date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    tx = a.post(f"{BASE_URL}/api/transactions", headers=ha, json={"kind":"expense","amount":10000,"category":"TEST Makan","note":"x","date":date})
    assert tx.status_code == 200
    budget = a.post(f"{BASE_URL}/api/budgets", headers=ha, json={"category":"TEST Makan","amount":200000,"month":month})
    assert budget.status_code == 200
    bid = budget.json()["budget_id"]; tid = tx.json()["transaction_id"]
    dashboard = a.get(f"{BASE_URL}/api/dashboard", headers=ha).json()
    found = next(x for x in dashboard["budgets"] if x["budget_id"] == bid)
    assert found["remaining"] == 190000 and found["spent"] == 10000
    assert b.delete(f"{BASE_URL}/api/transactions/{tid}", headers=hb).status_code == 404
    assert b.delete(f"{BASE_URL}/api/budgets/{bid}", headers=hb).status_code == 404
    assert a.delete(f"{BASE_URL}/api/transactions/{tid}", headers=ha).status_code == 200
    assert a.delete(f"{BASE_URL}/api/budgets/{bid}", headers=ha).status_code == 200

def test_bill_delete(users):
    a, ha = users[0]
    r = a.post(f"{BASE_URL}/api/bills", headers=ha, json={"name":"TEST Bill","amount":50000,"due_day":15})
    assert r.status_code == 200
    bid = r.json()["bill_id"]
    assert a.delete(f"{BASE_URL}/api/bills/{bid}", headers=ha).status_code == 200