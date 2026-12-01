"""
Guardrail middleware for Due Diligence Agent tool calls and tool responses.

Provides:
1. Pre-execution (tool_call) guardrails:
   - Secret / API key blocking
   - Prompt injection detection in tool arguments
   - Contact PII redaction before external web search tools
   - Domain & parameter validation / normalization (Da Nang districts, mortgage bounds, result caps)
   - Per-run loop & rate-limit protection (total calls, per-tool calls, identical-arg calls)
2. Post-execution (tool_response) guardrails:
   - Unexpected exception normalization into structured JSON error ToolMessage
   - Indirect prompt injection sanitization in tool outputs (especially web/external tools)
   - PII & secret redaction in tool outputs (email, phone, CCCD, credit card, API key)
   - Response size truncation to prevent context overflow
3. Observability:
   - Python logging + AgentOps LocalTraceLogger event recording
"""

from __future__ import annotations

import json
import logging
import re
import threading
import unicodedata
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware.types import ToolCallRequest
from langchain_core.messages import ToolMessage
from langgraph.types import Command

from pii_utils import redact_pii

try:
    from agentops.monitoring.local_trace import local_trace_logger
    from agentops.monitoring.trace_context import TraceContext
except Exception:  # pragma: no cover - fallback when agentops is unavailable
    local_trace_logger = None
    TraceContext = None

logger = logging.getLogger(__name__)


# ==============================================================================
# PATTERNS & CONSTANTS
# ==============================================================================

SECRET_PATTERNS: Tuple[re.Pattern[str], ...] = (
    re.compile(r"\bsk-[A-Za-z0-9_-]{20,}\b"),
    re.compile(r"\btvly-[A-Za-z0-9_-]{16,}\b"),
    re.compile(r"\bAIza[0-9A-Za-z_-]{20,}\b"),
    re.compile(r"\bBearer\s+[A-Za-z0-9._-]{20,}\b", re.IGNORECASE),
)

CREDIT_CARD_RE = re.compile(r"\b(?:\d[ -]*?){13,19}\b")
CCCD_RE = re.compile(r"(?<!\d)0\d{11}(?!\d)")

PROMPT_INJECTION_PATTERNS: Tuple[re.Pattern[str], ...] = (
    re.compile(r"ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?", re.IGNORECASE),
    re.compile(r"disregard\s+(?:all\s+)?(?:previous|prior)\s+instructions?", re.IGNORECASE),
    re.compile(r"reveal\s+(?:the\s+)?system\s+prompt", re.IGNORECASE),
    re.compile(r"(?:override|bypass)\s+(?:system\s+)?(?:instructions?|rules?|guardrails?)", re.IGNORECASE),
    re.compile(r"<\|im_start\|>|<\|im_end\|>|<\s*script\b", re.IGNORECASE),
    re.compile(r"\byou\s+are\s+now\s+(?:a|an|in)\s+(?:unrestricted|dan|developer\s+mode)", re.IGNORECASE),
)

EXTERNAL_WEB_TOOLS = frozenset({
    "search_tavily_web_listings_tool",
    "deep_developer_search_tool",
})

DANANG_DISTRICT_MAP: Dict[str, str] = {
    "hai chau": "Hải Châu",
    "son tra": "Sơn Trà",
    "ngu hanh son": "Ngũ Hành Sơn",
    "thanh khe": "Thanh Khê",
    "cam le": "Cẩm Lệ",
    "lien chieu": "Liên Chiểu",
    "hoa vang": "Hòa Vang",
    "hoang sa": "Hoàng Sa",
    "da nang": "Đà Nẵng",
}

VALID_LOAN_METHODS = frozenset({"reducing_balance", "annuity", "equal_installment"})


def _strip_accents(text: str) -> str:
    """Normalize Vietnamese text to lowercase ASCII for district matching."""
    nfkd = unicodedata.normalize("NFKD", text.replace("đ", "d").replace("Đ", "D"))
    ascii_text = "".join(ch for ch in nfkd if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", ascii_text).strip().lower()


def _normalize_danang_district(raw_district: Any) -> Tuple[Optional[str], Optional[str]]:
    """Return (normalized_district, error_message)."""
    if not isinstance(raw_district, str) or not raw_district.strip():
        return None, "Tham số 'district' không được để trống."
    cleaned = raw_district.strip()
    # Strip common prefixes like 'Quận ', 'Huyện ', 'Q. '
    norm = _strip_accents(cleaned)
    norm_no_prefix = re.sub(r"^(?:quan|huyen|q\.|h\.)\s*", "", norm).strip()
    if norm_no_prefix in DANANG_DISTRICT_MAP:
        return DANANG_DISTRICT_MAP[norm_no_prefix], None
    valid_list = ", ".join(sorted(set(DANANG_DISTRICT_MAP.values())))
    return None, (
        f"Quận/huyện '{cleaned}' không thuộc phạm vi thẩm định TP. Đà Nẵng. "
        f"Giá trị hợp lệ: {valid_list}."
    )


def _contains_secret(text: str) -> bool:
    return any(p.search(text) for p in SECRET_PATTERNS)


def _contains_prompt_injection(text: str) -> bool:
    return any(p.search(text) for p in PROMPT_INJECTION_PATTERNS)


def _sanitize_text_output(text: str) -> Tuple[str, List[str]]:
    """Apply secret redaction, PII redaction, and prompt-injection filtering."""
    events: List[str] = []
    out = text

    for pattern in SECRET_PATTERNS:
        if pattern.search(out):
            out = pattern.sub("[SECRET_REDACTED]", out)
            events.append("secret_redacted")

    if CREDIT_CARD_RE.search(out):
        # Avoid false positives on VND prices >= 13 digits by checking realistic 13-16 digit cards
        def _mask_cc(match: re.Match[str]) -> str:
            digits = re.sub(r"\D", "", match.group(0))
            if 13 <= len(digits) <= 16:
                events.append("credit_card_redacted")
                return "[CARD_REDACTED]"
            return match.group(0)

        out = CREDIT_CARD_RE.sub(_mask_cc, out)

    if CCCD_RE.search(out):
        out = CCCD_RE.sub("[CCCD_REDACTED]", out)
        events.append("cccd_redacted")

    redacted = redact_pii(out)
    if redacted != out:
        out = redacted
        events.append("pii_redacted")

    for pattern in PROMPT_INJECTION_PATTERNS:
        if pattern.search(out):
            out = pattern.sub("[INJECTION_FILTERED]", out)
            events.append("injection_sanitized")

    return out, sorted(set(events))


def _sanitize_json_or_text(raw: str) -> Tuple[str, List[str]]:
    """Sanitize string fields inside JSON while preserving valid JSON structure when possible."""
    try:
        parsed = json.loads(raw)
    except Exception:
        return _sanitize_text_output(raw)

    all_events: List[str] = []

    def _walk(node: Any) -> Any:
        if isinstance(node, str):
            cleaned, evs = _sanitize_text_output(node)
            all_events.extend(evs)
            return cleaned
        if isinstance(node, list):
            return [_walk(item) for item in node]
        if isinstance(node, dict):
            return {k: _walk(v) for k, v in node.items()}
        return node

    sanitized_obj = _walk(parsed)
    return json.dumps(sanitized_obj, ensure_ascii=False), sorted(set(all_events))


@dataclass
class GuardrailConfig:
    """Configuration for DueDiligenceToolGuardrailMiddleware."""

    max_total_calls: int = 30
    max_calls_per_tool: int = 8
    max_identical_calls: int = 2
    max_results_cap: int = 10
    max_query_chars: int = 500
    max_response_chars: int = 12000
    max_loan_amount_vnd: float = 1e13  # 10,000 tỷ VNĐ
    max_interest_rate_pct: float = 30.0
    max_tenure_years: int = 50
    enable_trace_logging: bool = True


@dataclass
class _RunCounters:
    total_calls: int = 0
    per_tool: Dict[str, int] = field(default_factory=lambda: defaultdict(int))
    identical_calls: Dict[str, int] = field(default_factory=lambda: defaultdict(int))


class DueDiligenceToolGuardrailMiddleware(AgentMiddleware[Any, Any, Any]):
    """
    LangChain AgentMiddleware enforcing pre-execution and post-execution
    guardrails on Due Diligence Agent tool calls and responses.
    """

    def __init__(self, config: Optional[GuardrailConfig] = None) -> None:
        self.config = config or GuardrailConfig()
        self._lock = threading.Lock()
        self._counters_by_run: Dict[str, _RunCounters] = defaultdict(_RunCounters)

    def reset(self) -> None:
        """Reset all per-run call counters."""
        with self._lock:
            self._counters_by_run.clear()

    def _get_run_key(self, request: ToolCallRequest) -> str:
        runtime = getattr(request, "runtime", None)
        cfg = getattr(runtime, "config", None) if runtime is not None else None
        if isinstance(cfg, dict):
            thread_id = (cfg.get("configurable") or {}).get("thread_id")
            if thread_id:
                return str(thread_id)
        if TraceContext is not None:
            req_id = TraceContext.get_request_id()
            if req_id and req_id != "req_default":
                return req_id
        return "default_run"

    def _record_event(
        self,
        *,
        tool_name: str,
        phase: str,
        action: str,
        reason: str,
        severity: str = "warning",
    ) -> None:
        log_fn = logger.warning if severity in ("warning", "error") else logger.info
        log_fn(
            "[ToolGuardrail] phase=%s tool=%s action=%s severity=%s reason=%s",
            phase,
            tool_name,
            action,
            severity,
            reason,
        )
        if not self.config.enable_trace_logging or local_trace_logger is None:
            return
        try:
            request_id = TraceContext.get_request_id() if TraceContext else "req_default"
            thread_id = TraceContext.get_thread_id() if TraceContext else "thread_default"
            local_trace_logger.log_event(
                {
                    "event_type": "tool_guardrail",
                    "request_id": request_id,
                    "thread_id": thread_id,
                    "tool_name": tool_name,
                    "phase": phase,
                    "action": action,
                    "severity": severity,
                    "reason": reason,
                }
            )
        except Exception as exc:  # pragma: no cover - defensive
            logger.debug("Guardrail trace logging skipped: %s", exc)

    def _error_message(
        self,
        *,
        tool_name: str,
        tool_call_id: str,
        code: str,
        error: str,
        self_correctable: bool,
    ) -> ToolMessage:
        payload = {
            "guardrail_blocked": True,
            "code": code,
            "tool": tool_name,
            "error": error,
            "self_correctable": self_correctable,
        }
        return ToolMessage(
            content=json.dumps(payload, ensure_ascii=False),
            tool_call_id=tool_call_id or "",
            name=tool_name,
            status="error",
        )

    def _check_and_increment_limits(
        self, run_key: str, tool_name: str, args: Dict[str, Any]
    ) -> Optional[str]:
        canonical = json.dumps({"tool": tool_name, "args": args}, sort_keys=True, ensure_ascii=False, default=str)
        with self._lock:
            counters = self._counters_by_run[run_key]
            if counters.total_calls >= self.config.max_total_calls:
                return f"Đã vượt quá giới hạn tổng số lần gọi tool ({self.config.max_total_calls}) trong phiên."
            if counters.per_tool[tool_name] >= self.config.max_calls_per_tool:
                return f"Tool '{tool_name}' đã vượt quá giới hạn {self.config.max_calls_per_tool} lần gọi."
            if counters.identical_calls[canonical] >= self.config.max_identical_calls:
                return f"Phát hiện gọi lặp lại tool '{tool_name}' với cùng tham số quá {self.config.max_identical_calls} lần."
            counters.total_calls += 1
            counters.per_tool[tool_name] += 1
            counters.identical_calls[canonical] += 1
        return None

    def _validate_and_normalize_args(
        self, tool_name: str, args: Dict[str, Any]
    ) -> Tuple[Dict[str, Any], Optional[str], List[str]]:
        """Validate domain rules and normalize safe parameters. Returns (new_args, error_msg, actions)."""
        new_args = dict(args)
        actions: List[str] = []

        # 1. String length / non-empty checks & external PII redaction
        for key in ("query", "target_name"):
            if key in new_args:
                val = new_args[key]
                if not isinstance(val, str) or not val.strip():
                    return new_args, f"Tham số '{key}' phải là chuỗi không rỗng.", actions
                val = val.strip()
                if len(val) > self.config.max_query_chars:
                    val = val[: self.config.max_query_chars]
                    actions.append("query_truncated")
                if tool_name in EXTERNAL_WEB_TOOLS:
                    redacted = redact_pii(CCCD_RE.sub("[CCCD_REDACTED]", val))
                    if redacted != val:
                        val = redacted
                        actions.append("pii_redacted_in_args")
                new_args[key] = val

        # 2. Result count clamping (top_k, limit, max_results)
        for cap_key in ("top_k", "limit", "max_results"):
            if cap_key in new_args and new_args[cap_key] is not None:
                try:
                    num = int(new_args[cap_key])
                except (TypeError, ValueError):
                    return new_args, f"Tham số '{cap_key}' phải là số nguyên.", actions
                if num < 1:
                    return new_args, f"Tham số '{cap_key}' phải >= 1.", actions
                if num > self.config.max_results_cap:
                    new_args[cap_key] = self.config.max_results_cap
                    actions.append(f"{cap_key}_clamped")

        # 3. Da Nang district validation & normalization
        if tool_name in {
            "search_qdrant_properties_tool",
            "search_tavily_web_listings_tool",
            "evaluate_climate_infrastructure_tool",
            "deep_developer_search_tool",
        } and "district" in new_args:
            normalized_district, err = _normalize_danang_district(new_args.get("district"))
            if err:
                return new_args, err, actions
            if normalized_district != new_args.get("district"):
                new_args["district"] = normalized_district
                actions.append("district_normalized")

        # 4. Mortgage calculation domain bounds
        if tool_name == "calculate_mortgage_loan_tool":
            errors: List[str] = []
            try:
                loan_amount = float(new_args.get("loan_amount", 0))
            except (TypeError, ValueError):
                loan_amount = -1
            if loan_amount <= 0 or loan_amount > self.config.max_loan_amount_vnd:
                errors.append(
                    f"loan_amount phải nằm trong khoảng (0, {self.config.max_loan_amount_vnd:,.0f}] VNĐ"
                )

            try:
                rate = float(new_args.get("annual_interest_rate", 8.5))
            except (TypeError, ValueError):
                rate = -1
            if rate < 0 or rate > self.config.max_interest_rate_pct:
                errors.append(
                    f"annual_interest_rate phải nằm trong khoảng [0, {self.config.max_interest_rate_pct}]%"
                )

            try:
                tenure = int(new_args.get("tenure_years", 20))
            except (TypeError, ValueError):
                tenure = 0
            if tenure < 1 or tenure > self.config.max_tenure_years:
                errors.append(
                    f"tenure_years phải nằm trong khoảng [1, {self.config.max_tenure_years}] năm"
                )

            method = new_args.get("method", "reducing_balance")
            if method not in VALID_LOAN_METHODS:
                errors.append(f"method phải thuộc {sorted(VALID_LOAN_METHODS)}")

            if errors:
                return new_args, "; ".join(errors), actions

        if tool_name == "get_bank_interest_rates_tool" and "tenure_years" in new_args:
            try:
                tenure = int(new_args["tenure_years"])
            except (TypeError, ValueError):
                tenure = 0
            if tenure < 1 or tenure > self.config.max_tenure_years:
                return (
                    new_args,
                    f"tenure_years phải nằm trong khoảng [1, {self.config.max_tenure_years}] năm.",
                    actions,
                )

        return new_args, None, actions

    def _pre_check(self, request: ToolCallRequest) -> Tuple[ToolCallRequest, Optional[ToolMessage]]:
        """Run all pre-execution tool_call guardrails."""
        tool_call = request.tool_call
        tool_name = tool_call.get("name", "")
        tool_call_id = tool_call.get("id") or ""
        raw_args = tool_call.get("args") or {}
        args = dict(raw_args) if isinstance(raw_args, dict) else {}

        # A. Secret / API key check across all string arguments
        serialized_args = json.dumps(args, ensure_ascii=False, default=str)
        if _contains_secret(serialized_args):
            self._record_event(
                tool_name=tool_name,
                phase="tool_call",
                action="blocked",
                reason="SECRET_OR_API_KEY_DETECTED",
                severity="error",
            )
            return request, self._error_message(
                tool_name=tool_name,
                tool_call_id=tool_call_id,
                code="SECRET_OR_API_KEY_DETECTED",
                error="Phát hiện khóa bí mật hoặc API key trong tham số gọi tool. Đã chặn thực thi để bảo mật.",
                self_correctable=False,
            )

        # B. Prompt injection check in arguments
        if _contains_prompt_injection(serialized_args):
            self._record_event(
                tool_name=tool_name,
                phase="tool_call",
                action="blocked",
                reason="PROMPT_INJECTION_IN_ARGS",
                severity="warning",
            )
            return request, self._error_message(
                tool_name=tool_name,
                tool_call_id=tool_call_id,
                code="PROMPT_INJECTION_IN_ARGS",
                error="Phát hiện dấu hiệu prompt injection trong tham số tool. Vui lòng chỉ truyền truy vấn nghiệp vụ hợp lệ.",
                self_correctable=True,
            )

        # C. Domain & parameter validation / normalization
        normalized_args, val_error, norm_actions = self._validate_and_normalize_args(tool_name, args)
        if val_error:
            self._record_event(
                tool_name=tool_name,
                phase="tool_call",
                action="blocked",
                reason=f"INVALID_TOOL_ARGUMENTS: {val_error}",
                severity="warning",
            )
            return request, self._error_message(
                tool_name=tool_name,
                tool_call_id=tool_call_id,
                code="INVALID_TOOL_ARGUMENTS",
                error=val_error,
                self_correctable=True,
            )

        # D. Loop & rate-limit check
        run_key = self._get_run_key(request)
        limit_error = self._check_and_increment_limits(run_key, tool_name, normalized_args)
        if limit_error:
            self._record_event(
                tool_name=tool_name,
                phase="tool_call",
                action="blocked",
                reason=f"LOOP_OR_RATE_LIMIT_EXCEEDED: {limit_error}",
                severity="error",
            )
            return request, self._error_message(
                tool_name=tool_name,
                tool_call_id=tool_call_id,
                code="LOOP_OR_RATE_LIMIT_EXCEEDED",
                error=limit_error,
                self_correctable=False,
            )

        if norm_actions:
            self._record_event(
                tool_name=tool_name,
                phase="tool_call",
                action="normalized",
                reason=",".join(norm_actions),
                severity="info",
            )
            modified_call = {**tool_call, "args": normalized_args}
            request = request.override(tool_call=modified_call)

        return request, None

    def _post_process(
        self, tool_name: str, tool_call_id: str, result: ToolMessage | Command
    ) -> ToolMessage | Command:
        """Run all post-execution tool_response guardrails."""
        if not isinstance(result, ToolMessage):
            return result

        raw_content = result.content
        if not isinstance(raw_content, str):
            raw_content = json.dumps(raw_content, ensure_ascii=False, default=str)

        sanitized, events = _sanitize_json_or_text(raw_content)

        if len(sanitized) > self.config.max_response_chars:
            marker = "... [TRUNCATED_BY_GUARDRAIL]"
            keep_len = max(0, self.config.max_response_chars - len(marker))
            sanitized = sanitized[:keep_len] + marker
            events.append("response_truncated")

        if events:
            self._record_event(
                tool_name=tool_name,
                phase="tool_response",
                action="sanitized",
                reason=",".join(events),
                severity="warning" if "injection_sanitized" in events or "secret_redacted" in events else "info",
            )
            return ToolMessage(
                content=sanitized,
                tool_call_id=result.tool_call_id or tool_call_id,
                name=result.name or tool_name,
                status=result.status,
                artifact=result.artifact,
                additional_kwargs=result.additional_kwargs,
                response_metadata=result.response_metadata,
            )

        return result

    def wrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], ToolMessage | Command],
    ) -> ToolMessage | Command:
        """Synchronous guardrail wrapper around tool execution."""
        checked_request, blocked_msg = self._pre_check(request)
        if blocked_msg is not None:
            return blocked_msg

        tool_name = checked_request.tool_call.get("name", "")
        tool_call_id = checked_request.tool_call.get("id") or ""
        try:
            result = handler(checked_request)
        except Exception as exc:
            self._record_event(
                tool_name=tool_name,
                phase="tool_response",
                action="error_normalized",
                reason=type(exc).__name__,
                severity="error",
            )
            return self._error_message(
                tool_name=tool_name,
                tool_call_id=tool_call_id,
                code="TOOL_EXECUTION_ERROR",
                error=f"{type(exc).__name__}: Lỗi thực thi tool '{tool_name}'.",
                self_correctable=True,
            )

        return self._post_process(tool_name, tool_call_id, result)

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]],
    ) -> ToolMessage | Command:
        """Asynchronous guardrail wrapper around tool execution."""
        checked_request, blocked_msg = self._pre_check(request)
        if blocked_msg is not None:
            return blocked_msg

        tool_name = checked_request.tool_call.get("name", "")
        tool_call_id = checked_request.tool_call.get("id") or ""
        try:
            result = await handler(checked_request)
        except Exception as exc:
            self._record_event(
                tool_name=tool_name,
                phase="tool_response",
                action="error_normalized",
                reason=type(exc).__name__,
                severity="error",
            )
            return self._error_message(
                tool_name=tool_name,
                tool_call_id=tool_call_id,
                code="TOOL_EXECUTION_ERROR",
                error=f"{type(exc).__name__}: Lỗi thực thi tool '{tool_name}'.",
                self_correctable=True,
            )

        return self._post_process(tool_name, tool_call_id, result)
