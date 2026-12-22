from datetime import datetime

from fastapi.testclient import TestClient

from app.main import create_app


def test_health_endpoint_returns_ok() -> None:
    client = TestClient(create_app())
    response = client.get("/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "reposneaker-ai-service"
    assert payload["version"] == "0.1.0"
    assert payload["environment"] in {"development", "test", "production"}
    datetime.fromisoformat(payload["timestamp"])
