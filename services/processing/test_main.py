from fastapi.testclient import TestClient
from main import app

client = TestClient(app)
headers = {"X-Service-Key": "local-check"}

def test_premium_precision_and_access(monkeypatch):
    monkeypatch.setenv("SERVICE_KEY", "local-check")
    data = {"base": 1001, "multiplier": "1.50"}
    assert client.post("/premium", json=data).status_code == 401
    assert client.post("/premium", json=data, headers=headers).json() == {"amount": 1502}

def test_benefit_boundaries(monkeypatch):
    monkeypatch.setenv("SERVICE_KEY", "local-check")
    assert client.post("/benefit", json={"amount": 200, "ceiling": 100, "deductible": 25}, headers=headers).json() == {"amount": 75}
    assert client.post("/benefit", json={"amount": 20, "ceiling": 100, "deductible": 25}, headers=headers).json() == {"amount": 0}
    assert client.post("/benefit", json={"amount": -1, "ceiling": 100, "deductible": 25}, headers=headers).status_code == 422

def test_analytics_uses_only_aggregates(monkeypatch):
    monkeypatch.setenv("SERVICE_KEY", "local-check")
    data = {"items": [{"state": "submitted", "amount": 60_000, "duration": None}, {"state": "paid", "amount": 5_000_000, "duration": 32}]}
    assert client.post("/analytics", json=data, headers=headers).json() == {
        "total": 2, "by_state": {"submitted": 1, "paid": 1}, "average_decision_seconds": 32.0, "large_amount_count": 1,
    }
