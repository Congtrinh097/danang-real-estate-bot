import os
import sys
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))

import property_url_extractor as extractor  # noqa: E402
from main import app  # noqa: E402


class _FakeStructuredLLM:
    def __init__(self, payload: extractor.ExtractedPropertyData):
        self._payload = payload

    def with_structured_output(self, _schema):
        return self

    def invoke(self, _prompt: str):
        return self._payload


def test_validate_public_url_blocks_ssrf_and_invalid_schemes():
    with pytest.raises(ValueError):
        extractor.validate_public_url("")
    with pytest.raises(ValueError):
        extractor.validate_public_url("ftp://example.com/nha")
    with pytest.raises(ValueError):
        extractor.validate_public_url("http://localhost:8000/secret")
    with pytest.raises(ValueError):
        extractor.validate_public_url("http://127.0.0.1/admin")
    with pytest.raises(ValueError):
        extractor.validate_public_url("http://192.168.1.10/router")


def test_extract_property_from_url_html_and_structured_llm():
    sample_html = """
    <html>
      <head>
        <title>Bán nhà 3 tầng đường Nguyễn Văn Linh, Hải Châu, Đà Nẵng</title>
        <meta property="og:title" content="Nhà phố 3 tầng Nguyễn Văn Linh 100m2" />
        <meta property="og:image" content="https://cdn.example.com/house.jpg" />
      </head>
      <body>
        <h1>Nhà phố 3 tầng Nguyễn Văn Linh 100m2</h1>
        <p>Giá bán 5.2 tỷ, diện tích 100 m2, sổ hồng chính chủ tại phường Nam Dương, quận Hải Châu.</p>
      </body>
    </html>
    """
    fake_resp = MagicMock()
    fake_resp.status_code = 200
    fake_resp.text = sample_html

    fake_payload = extractor.ExtractedPropertyData(
        title="Nhà phố 3 tầng Nguyễn Văn Linh 100m2",
        price=5_200_000_000,
        area_m2=100.0,
        district="Hải Châu",
        ward="Nam Dương",
        property_type="house",
        legal_status="Sổ hồng chính chủ",
        description="Nhà phố 3 tầng trung tâm Hải Châu.",
    )

    with patch("property_url_extractor.socket.getaddrinfo", return_value=[(2, 1, 6, "", ("93.184.216.34", 0))]), \
         patch("property_url_extractor.requests.get", return_value=fake_resp):
        result = extractor.extract_property_from_url(
            "https://batdongsan.com.vn/ban-nha-rieng-hai-chau-100m2",
            llm=_FakeStructuredLLM(fake_payload),
        )

    assert result.title == "Nhà phố 3 tầng Nguyễn Văn Linh 100m2"
    assert result.price == 5_200_000_000
    assert result.area_m2 == 100.0
    assert result.district == "Hải Châu"
    assert result.image == "https://cdn.example.com/house.jpg"
    assert result.extraction_method == "direct_http_bs4"
    assert result.warnings == []


def test_api_properties_and_extract_url_endpoints():
    client = TestClient(app)

    res_props = client.get("/api/properties")
    assert res_props.status_code == 200
    body = res_props.json()
    assert body["success"] is True
    assert body["total"] > 0
    assert len(body["properties"]) == body["total"]

    res_bad = client.post("/api/due-diligence/extract-url", json={"url": "http://127.0.0.1:8000"})
    assert res_bad.status_code == 400
