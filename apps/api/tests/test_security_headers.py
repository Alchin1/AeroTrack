from fastapi.testclient import TestClient


def test_json_responses_carry_security_headers(client: TestClient) -> None:
    for path in ("/health", "/api/v1/status", "/api/v1/does-not-exist"):
        headers = client.get(path).headers
        assert headers["x-content-type-options"] == "nosniff"
        assert headers["x-frame-options"] == "DENY"
        assert headers["referrer-policy"] == "strict-origin-when-cross-origin"
        assert headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"


def test_documentation_pages_keep_default_content_policy(client: TestClient) -> None:
    response = client.get("/docs")
    assert response.status_code == 200
    assert "content-security-policy" not in response.headers
    assert response.headers["x-frame-options"] == "DENY"
