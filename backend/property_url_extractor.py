"""
backend/property_url_extractor.py
Extracts structured real estate property details from an arbitrary property listing URL.

Pipeline:
1. URL validation & SSRF protection (blocks non-HTTP(S) schemes and private/loopback IPs).
2. Tiered content fetching:
   - Tier 1: Tavily Extract API (handles JS-rendered & anti-bot pages when configured).
   - Tier 2: Direct HTTP fetch + BeautifulSoup (title, OpenGraph, JSON-LD, cleaned text).
   - Tier 3: Tavily Search fallback using the URL/slug if direct fetch is blocked or empty.
3. LLM structured extraction (ChatOpenAI + Pydantic schema) with safe fallback.
"""

import ipaddress
import json
import logging
import re
import socket
from typing import Any, Dict, List, Literal, Optional
from urllib.parse import urlparse

import requests
from bs4 import BeautifulSoup
from pydantic import BaseModel, Field

from config import settings

logger = logging.getLogger(__name__)

_DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
}


class ExtractedPropertyData(BaseModel):
    """Structured property data extracted from a real estate listing URL."""

    title: str = Field(default="Bất động sản từ liên kết", description="Tiêu đề tin đăng BĐS")
    price: float = Field(default=0.0, ge=0.0, description="Giá bán/thuê quy đổi ra VNĐ (ví dụ 3.5 tỷ -> 3500000000). Đặt 0 nếu thỏa thuận/không rõ.")
    area_m2: float = Field(default=0.0, ge=0.0, description="Diện tích tính bằng m2. Đặt 0 nếu không rõ.")
    district: str = Field(default="", description="Quận/Huyện (ví dụ: Hải Châu, Sơn Trà, Ngũ Hành Sơn, Cẩm Lệ, Liên Chiểu, Thanh Khê, Hòa Vang).")
    ward: Optional[str] = Field(default="", description="Phường/Xã nếu có.")
    property_type: Literal["land", "house", "apartment", "villa", "shophouse", "other"] = Field(
        default="other",
        description="Loại hình BĐS: land (đất nền), house (nhà phố), apartment (căn hộ), villa (biệt thự), shophouse, other.",
    )
    category: Literal["sale", "rent"] = Field(default="sale", description="Giao dịch mua bán (sale) hoặc cho thuê (rent).")
    legal_status: Optional[str] = Field(default="", description="Tình trạng pháp lý (Sổ đỏ, Sổ hồng, Hợp đồng mua bán...).")
    developer_name: Optional[str] = Field(default="", description="Tên chủ đầu tư hoặc dự án nếu có.")
    bedrooms: Optional[int] = Field(default=0, ge=0)
    bathrooms: Optional[int] = Field(default=0, ge=0)
    direction: Optional[str] = Field(default="", description="Hướng nhà/đất nếu có.")
    description: str = Field(default="", description="Tóm tắt ngắn gọn đặc điểm BĐS từ tin đăng.")
    image: Optional[str] = Field(default=None, description="URL ảnh đại diện nếu trích xuất được.")
    source_url: str = Field(default="")
    extraction_method: str = Field(default="unknown")
    warnings: List[str] = Field(default_factory=list)


def validate_public_url(raw_url: str) -> str:
    """Validate URL format and block private/internal IP targets to prevent SSRF."""
    url = (raw_url or "").strip()
    if not url:
        raise ValueError("Vui lòng nhập đường dẫn (URL) bất động sản.")

    parsed = urlparse(url)
    if parsed.scheme.lower() not in ("http", "https"):
        raise ValueError("URL phải bắt đầu bằng http:// hoặc https://.")

    hostname = (parsed.hostname or "").strip().lower()
    if not hostname:
        raise ValueError("URL không hợp lệ: thiếu tên miền.")

    if hostname in ("localhost", "localhost.localdomain"):
        raise ValueError("Không cho phép truy cập địa chỉ nội bộ.")

    # Direct IP literal check
    try:
        ip_obj = ipaddress.ip_address(hostname)
        if _is_disallowed_ip(ip_obj):
            raise ValueError("Không cho phép truy cập địa chỉ IP nội bộ hoặc đặc biệt.")
        return url
    except ValueError as exc:
        if "Không cho phép" in str(exc):
            raise

    # DNS resolution check
    try:
        addr_infos = socket.getaddrinfo(hostname, None)
    except socket.gaierror as exc:
        raise ValueError(f"Không thể phân giải tên miền '{hostname}'.") from exc

    for info in addr_infos:
        ip_str = info[4][0]
        ip_obj = ipaddress.ip_address(ip_str)
        if _is_disallowed_ip(ip_obj):
            raise ValueError("Tên miền trỏ về địa chỉ IP nội bộ không được phép.")

    return url


def _is_disallowed_ip(ip_obj: ipaddress._BaseAddress) -> bool:
    return (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def _parse_html_content(html: str) -> Dict[str, Any]:
    """Extract title, OpenGraph tags, JSON-LD blocks, and cleaned body text from HTML."""
    soup = BeautifulSoup(html, "html.parser")

    title = ""
    if soup.title and soup.title.string:
        title = soup.title.string.strip()

    og_data: Dict[str, str] = {}
    for meta in soup.find_all("meta"):
        prop = (meta.get("property") or meta.get("name") or "").strip().lower()
        content = (meta.get("content") or "").strip()
        if prop in ("og:title", "og:description", "og:image", "description") and content:
            og_data[prop] = content

    json_ld_blocks: List[str] = []
    for script in soup.find_all("script", attrs={"type": "application/ld+json"}):
        raw_json = (script.string or "").strip()
        if raw_json:
            json_ld_blocks.append(raw_json[:2000])

    for tag in soup(["script", "style", "noscript", "svg", "nav", "footer", "header"]):
        tag.decompose()

    text = re.sub(r"\s+", " ", soup.get_text(" ", strip=True)).strip()

    return {
        "title": og_data.get("og:title") or title,
        "description": og_data.get("og:description") or og_data.get("description") or "",
        "image": og_data.get("og:image"),
        "json_ld": "\n".join(json_ld_blocks[:3]),
        "body_text": text[:6500],
    }


def _fetch_via_tavily_extract(url: str) -> Optional[Dict[str, Any]]:
    api_key = getattr(settings, "TAVILY_API_KEY", "") or ""
    if not api_key:
        return None
    try:
        from tavily import TavilyClient

        client = TavilyClient(api_key=api_key)
        response = client.extract(urls=[url])
        results = response.get("results") or []
        if results and results[0].get("raw_content"):
            raw = str(results[0]["raw_content"])
            images = results[0].get("images") or []
            return {
                "title": "",
                "description": "",
                "image": images[0] if images else None,
                "json_ld": "",
                "body_text": raw[:7000],
                "method": "tavily_extract",
            }
    except Exception as exc:
        logger.warning("Tavily extract failed for %s: %s", url, exc)
    return None


def _fetch_via_http(url: str) -> Optional[Dict[str, Any]]:
    try:
        resp = requests.get(url, headers=_DEFAULT_HEADERS, timeout=12, allow_redirects=True)
        if resp.status_code >= 400 or not resp.text:
            logger.info("Direct HTTP fetch returned status %s for %s", resp.status_code, url)
            return None
        parsed = _parse_html_content(resp.text)
        if len(parsed.get("body_text", "")) < 120 and not parsed.get("title"):
            return None
        parsed["method"] = "direct_http_bs4"
        return parsed
    except Exception as exc:
        logger.warning("Direct HTTP fetch failed for %s: %s", url, exc)
        return None


def _fetch_via_tavily_search(url: str) -> Optional[Dict[str, Any]]:
    api_key = getattr(settings, "TAVILY_API_KEY", "") or ""
    if not api_key:
        return None
    try:
        from tavily import TavilyClient

        client = TavilyClient(api_key=api_key)
        parsed_url = urlparse(url)
        slug_words = re.sub(r"[-_/]+", " ", parsed_url.path).strip()
        query = f"{parsed_url.netloc} {slug_words}" if slug_words else url
        res = client.search(query=query[:200], max_results=3)
        results = res.get("results") or []
        if not results:
            return None

        snippets = []
        top_title = ""
        for idx, item in enumerate(results):
            if idx == 0:
                top_title = item.get("title") or ""
            snippets.append(
                f"- Title: {item.get('title', '')}\n"
                f"  URL: {item.get('url', '')}\n"
                f"  Content: {item.get('content', '')}"
            )
        return {
            "title": top_title,
            "description": "",
            "image": None,
            "json_ld": "",
            "body_text": "\n".join(snippets)[:6000],
            "method": "tavily_search_fallback",
        }
    except Exception as exc:
        logger.warning("Tavily search fallback failed for %s: %s", url, exc)
    return None


def _extract_with_llm(
    fetched: Dict[str, Any],
    url: str,
    llm: Optional[Any] = None,
) -> ExtractedPropertyData:
    """Use LLM structured output to normalize scraped page content into ExtractedPropertyData."""
    if llm is None:
        from langchain_openai import ChatOpenAI

        kwargs: Dict[str, Any] = {
            "model": settings.OPENAI_MODEL_NAME,
            "api_key": settings.OPENAI_API_KEY,
            "temperature": 0.0,
            "request_timeout": 30.0,
        }
        if settings.OPENAI_BASE_URL:
            kwargs["base_url"] = settings.OPENAI_BASE_URL
        llm = ChatOpenAI(**kwargs)

    prompt = (
        "Bạn là chuyên gia trích xuất dữ liệu bất động sản Việt Nam.\n"
        "Hãy đọc nội dung trang tin đăng BĐS dưới đây và trích xuất chính xác các thông tin có cấu trúc.\n"
        "Quy tắc:\n"
        "- Giá (`price`): quy đổi về VNĐ (ví dụ: 3.5 tỷ -> 3500000000; 850 triệu -> 850000000; 15 triệu/tháng -> 15000000). "
        "Nếu ghi 'Thỏa thuận' hoặc không có giá cụ thể, đặt `price = 0` và ghi chú vào `warnings`.\n"
        "- Diện tích (`area_m2`): số m2 (ví dụ: 100m2 -> 100). Nếu không rõ, đặt `area_m2 = 0` và ghi chú vào `warnings`.\n"
        "- Quận/Huyện (`district`) và Phường/Xã (`ward`): chuẩn hóa tên hành chính (ví dụ: 'Hải Châu', 'Sơn Trà', 'Ngũ Hành Sơn', 'Cẩm Lệ', 'Liên Chiểu', 'Thanh Khê', 'Hòa Vang' nếu ở Đà Nẵng, hoặc tên quận/huyện thực tế của tin đăng).\n"
        "- Không bịa đặt thông tin không có trong văn bản.\n\n"
        f"URL nguồn: {url}\n"
        f"Tiêu đề trang: {fetched.get('title', '')}\n"
        f"Mô tả meta: {fetched.get('description', '')}\n"
        f"JSON-LD: {fetched.get('json_ld', '')}\n"
        f"Nội dung chính:\n{fetched.get('body_text', '')}\n"
    )

    structured_llm = llm.with_structured_output(ExtractedPropertyData)
    result: ExtractedPropertyData = structured_llm.invoke(prompt)

    if not result.title or result.title == "Bất động sản từ liên kết":
        result.title = fetched.get("title") or "Bất động sản từ liên kết"
    if not result.image and fetched.get("image"):
        result.image = fetched["image"]
    if not result.description and fetched.get("description"):
        result.description = fetched["description"]

    result.source_url = url
    result.extraction_method = fetched.get("method", "llm")
    return result


def extract_property_from_url(raw_url: str, llm: Optional[Any] = None) -> ExtractedPropertyData:
    """
    Validate a real estate URL, fetch its content using tiered fetchers,
    and return structured ExtractedPropertyData.
    """
    url = validate_public_url(raw_url)

    fetched = _fetch_via_http(url)
    if fetched is None:
        fetched = _fetch_via_tavily_extract(url)
    if fetched is None:
        fetched = _fetch_via_tavily_search(url)

    if fetched is None:
        raise ValueError(
            "Không thể truy cập hoặc trích xuất nội dung từ đường dẫn này (trang web có thể đang bật chặn bot). "
            "Bạn có thể chuyển sang nhập thủ công hoặc chọn BĐS từ danh sách."
        )

    try:
        extracted = _extract_with_llm(fetched, url, llm=llm)
    except Exception as exc:
        logger.warning("LLM structured extraction failed for %s: %s", url, exc)
        extracted = ExtractedPropertyData(
            title=fetched.get("title") or "Bất động sản từ liên kết",
            description=fetched.get("description") or fetched.get("body_text", "")[:400],
            image=fetched.get("image"),
            source_url=url,
            extraction_method=f"{fetched.get('method', 'unknown')}_fallback",
            warnings=["Không thể phân tích tự động đầy đủ bằng AI; vui lòng kiểm tra và điền bổ sung thông tin bên dưới."],
        )

    if fetched.get("method") == "tavily_search_fallback":
        extracted.warnings.append(
            "Trang nguồn chặn truy cập trực tiếp; dữ liệu được khôi phục từ chỉ mục tìm kiếm nên cần kiểm tra lại."
        )
    if extracted.price <= 0:
        extracted.warnings.append("Chưa xác định được giá cụ thể từ liên kết — vui lòng nhập giá trước khi thẩm định.")
    if extracted.area_m2 <= 0:
        extracted.warnings.append("Chưa xác định được diện tích (m²) — vui lòng bổ sung trước khi thẩm định.")
    if not extracted.district:
        extracted.warnings.append("Chưa xác định được Quận/Huyện — vui lòng nhập khu vực trước khi thẩm định.")

    # Deduplicate warnings preserving order
    extracted.warnings = list(dict.fromkeys(extracted.warnings))
    return extracted
