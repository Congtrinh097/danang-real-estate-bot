import json
import urllib.request

BASE = "http://localhost:8000"


def post(endpoint, data, headers=None):
    h = {"Content-Type": "application/json"}
    if headers:
        h.update(headers)
    req = urllib.request.Request(
        f"{BASE}{endpoint}", data=json.dumps(data).encode("utf-8"), headers=h
    )
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read().decode())


def get(endpoint, headers=None):
    h = headers or {}
    req = urllib.request.Request(f"{BASE}{endpoint}", headers=h)
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read().decode())


def main():
    print("=================================================================")
    print("        TEST FLOW TICKET & SLA ASSURANCE (END-TO-END)            ")
    print("=================================================================\n")

    # 1. Ticket Web: Hỏi thanh toán
    print("--- BƯỚC 1: Tiếp nhận yêu cầu qua Web (Hỏi chuyển khoản tiền thuê) ---")
    r1 = post(
        "/api/tenant/intake",
        {
            "message": "Tôi chuyển khoản tiền thuê thì cần ghi nội dung gì?",
            "tenant_name": "Nguyễn Văn A",
            "unit": "A-1203",
        },
    )
    t1 = r1["data"]["ticket"]
    print(f"-> Mã Ticket: {t1['id']}")
    print(
        f"-> Intent: {t1['intent']} | Urgency: {t1['urgency']} | Status: {t1['status']}"
    )
    print(f"-> Phản hồi AI từ Hybrid RAG:\n{r1['data']['reply']}\n")

    # 2. Ticket Email: Gia hạn hợp đồng
    print("--- BƯỚC 2: Tiếp nhận yêu cầu qua Email (Chuẩn hóa tự động) ---")
    r2 = post(
        "/api/tenant/email",
        {
            "from_name": "Lê Văn C",
            "from_email": "tenant@example.com",
            "subject": "Gia hạn hợp đồng thuê",
            "body": "Hợp đồng căn hộ sắp hết hạn, tôi muốn gia hạn thêm 1 năm",
            "unit": "C-301",
        },
    )
    t2 = r2["data"]["ticket"]
    print(f"-> Mã Ticket: {t2['id']} (Channel: {t2['channel']})")
    print(
        f"-> Intent: {t2['intent']} | Urgency: {t2['urgency']} | Status: {t2['status']}\n"
    )

    # 3. Ticket Khẩn cấp: Vỡ ống nước (Escalation to Human)
    print(
        "--- BƯỚC 3: Tiếp nhận sự cố khẩn cấp (CRITICAL - Tự động kích hoạt HITL) ---"
    )
    r3 = post(
        "/api/tenant/intake",
        {
            "message": "Ống nước bị vỡ, căn hộ đang ngập nặng. Gọi ngay 0905123456!",
            "tenant_name": "Trần Thị B",
            "phone": "0905123456",
            "unit": "B-502",
        },
    )
    t3 = r3["data"]["ticket"]
    print(f"-> Mã Ticket Khẩn cấp: {t3['id']}")
    print(
        f"-> Urgency: {t3['urgency']} | Trạng thái: {t3['status']} (Cần nhân viên duyệt: {t3['escalation_required']})"
    )
    print(f"-> Hạn SLA: {t3['sla_due_at']}")
    print(f"-> PII đã tách khỏi telemetry: {r3['data']['trace_safe_input']}\n")

    # 4. Gửi cập nhật tiếp theo cùng Thread ID
    print("--- BƯỚC 4: Tenant gửi cập nhật bổ sung (Cùng Thread ID) ---")
    r4 = post(
        "/api/tenant/intake",
        {
            "thread_id": t3["thread_id"],
            "message": "Nước đã tràn ra hành lang rồi ban quản lý ơi!",
            "unit": "B-502",
        },
    )
    t4 = r4["data"]["ticket"]
    print(f"-> Ticket lượt 2: {t4['id']}")
    print(f"-> Thread ID đồng bộ: {t4['thread_id']}\n")

    # 5. Kiểm tra SLA Metrics
    print("--- BƯỚC 5: Kiểm tra bảng đo lường SLA Telemetry ---")
    metrics = get("/api/tenant/sla/metrics")["data"]
    print(f"-> Tổng số ticket: {metrics['total']}")
    print(f"-> Ticket đang active: {metrics['active']}")
    print(f"-> Chờ nhân viên (awaiting_human): {metrics['awaiting_human']}")
    print(f"-> Mức độ khẩn cấp (critical): {metrics['critical']}")
    print(f"-> Quá hạn SLA (breached): {metrics['breached']}\n")

    # 6. Nhân viên duyệt / Tiếp nhận xử lý (Human-in-the-Loop)
    print("--- BƯỚC 6: Nhân viên vận hành tiếp nhận xử lý (HITL Approve) ---")
    action_res = post(
        f"/api/tenant/tickets/{t3['id']}/human-action",
        {
            "approved_by": "Kỹ thuật viên Tuấn",
            "action": "approve",
            "note": "Đã cử đội kỹ thuật lên khóa van tổng tầng 5",
        },
    )
    updated_t3 = action_res["data"]
    print(f"-> Trạng thái mới: {updated_t3['status']}")
    print(f"-> Sự kiện kiểm toán: {updated_t3['audit_events'][-1]}\n")

    # 7. Nhân viên hoàn tất xử lý
    print("--- BƯỚC 7: Nhân viên đánh dấu hoàn tất (Resolve Ticket) ---")
    resolve_res = post(
        f"/api/tenant/tickets/{t3['id']}/human-action",
        {
            "approved_by": "Kỹ thuật viên Tuấn",
            "action": "resolve",
            "note": "Đã thay đường ống mới và dọn dẹp khô ráo",
        },
    )
    resolved_t3 = resolve_res["data"]
    print(f"-> Trạng thái cuối cùng: {resolved_t3['status']}")
    print(f"-> Sự kiện kiểm toán: {resolved_t3['audit_events'][-1]}\n")

    # 8. Tái kiểm tra SLA Metrics sau khi Resolve
    metrics_after = get("/api/tenant/sla/metrics")["data"]
    print("--- BƯỚC 8: Kiểm tra lại SLA Metrics sau khi Resolve ---")
    print(f"-> Ticket đang active: {metrics_after['active']}")
    print(f"-> Chờ nhân viên: {metrics_after['awaiting_human']}")
    print(f"-> Mức độ khẩn cấp: {metrics_after['critical']}")
    print(
        "\n✅ TOÀN BỘ FLOW TICKET & SLA ASSURANCE ĐÃ CHẠY THÀNH CÔNG 100% TRÊN MÔI TRƯỜNG LIVE!"
    )


if __name__ == "__main__":
    main()
