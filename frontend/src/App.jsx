import React, { useState, useRef, useEffect } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import {
  Send,
  Building2,
  MapPin,
  Bed,
  Maximize2,
  CheckCircle2,
  X,
  Plus,
  MessageSquare,
  Trash2,
  Scale,
  FileText,
  UploadCloud,
  Eye,
  Check,
  AlertCircle,
  Database,
  ArrowRight,
  Menu,
  Paperclip,
  Copy,
  Sparkles,
  Loader2,
  ChevronDown,
  ChevronUp,
  Activity,
  BarChart3,
  DollarSign,
  LifeBuoy,
  Clock,
  ShieldCheck,
  RefreshCw,
  Wallet,
  CreditCard,
  ShieldAlert,
  Users,
  Landmark,
  History,
  Lock
} from "lucide-react";
import AgentOpsAdmin from "./components/AgentOpsAdmin";
import TopupModal from "./components/TopupModal";
import DueDiligenceModal from "./components/DueDiligenceModal";
import DueDiligenceHistory from "./components/DueDiligenceHistory";
import DueDiligenceSettingsModal from "./components/DueDiligenceSettingsModal";
import DueDiligenceWorkspace from "./components/DueDiligenceWorkspace";
import ErrorBoundary from "./components/ErrorBoundary";
import "./components/DueDiligenceModal.css";

const SAMPLE_CONTRACT_PROMPT = `THỎA THUẬN ĐẶT CỌC MUA BÁN CĂN HỘ CHUNG CƯ HÌNH THÀNH TRONG TƯƠNG LAI
Hôm nay, ngày 10/10/2024, tại quận Sơn Trà, TP. Đà Nẵng:
- Bên A (Bên Bán): Công ty Cổ phần Đầu tư Bất động sản XYZ (Chủ đầu tư dự án căn hộ The Ocean View Đà Nẵng).
- Bên B (Bên Mua): Ông Nguyễn Văn A, CCCD số 04809000xxxx.

Hai bên thống nhất ký thỏa thuận đặt cọc với các điều khoản sau:
Điều 1: Căn hộ số A12-05 tại dự án The Ocean View, quận Sơn Trà, TP. Đà Nẵng. Dự án đang hoàn thiện móng cọc. Giá bán: 2.000.000.000 VNĐ (Hai tỷ đồng).
Điều 2: Tiền đặt cọc: Bên B đồng ý đặt cọc cho Bên A số tiền là 300.000.000 VNĐ (Ba trăm triệu đồng, tương đương 15% tổng giá trị căn hộ) ngay sau khi ký thỏa thuận này.
Điều 3: Phạt vi phạm:
- Nếu Bên B (Bên mua) không tiếp tục ký Hợp đồng mua bán đúng thời hạn thì Bên B sẽ mất toàn bộ số tiền đặt cọc 300.000.000 VNĐ cho Bên A.
- Nếu Bên A (Bên bán) không tiếp tục bán căn hộ cho Bên B thì Bên A chỉ có trách nhiệm hoàn trả lại số tiền đặt cọc gốc 300.000.000 VNĐ cho Bên B trong vòng 30 ngày mà không phải chịu bất kỳ khoản phạt cọc hay bồi thường nào khác.
Điều 4: Nghĩa vụ thuế phí: Mọi khoản thuế TNCN, lệ phí trước bạ và phí cấp sổ hồng do Bên B (Bên mua) tự chịu chi phí.

Nhờ AI thẩm định các điều khoản, bẫy cọc và tính hợp pháp của bản thỏa thuận đặt cọc này giúp tôi!`;

const INITIAL_GREETING = {
  sender: "bot",
  text: "Xin chào anh/chị! Em là trợ lý tư vấn Bất động sản và Pháp lý nhà ở tại Đà Nẵng. Anh/chị đang có nhu cầu tìm mua, chuyển nhượng nhà đất hay cần thẩm định dự án, tư vấn pháp lý, sổ đỏ, hợp đồng đặt cọc ạ?",
  properties: [],
  citations: []
};

const createNewThreadObject = () => {
  const id = "session_" + Date.now().toString(36) + "_" + Math.random().toString(36).substring(2, 6);
  return {
    id,
    title: "Cuộc trò chuyện mới",
    messages: [INITIAL_GREETING],
    createdAt: Date.now()
  };
};

const USER_ID_KEY = "danang_re_user_id";

const getOrCreateUserId = () => {
  try {
    let uid = localStorage.getItem(USER_ID_KEY);
    if (!uid) {
      uid = "usr_" + Date.now().toString(36) + "_" + Math.random().toString(36).substring(2, 9);
      localStorage.setItem(USER_ID_KEY, uid);
    }
    return uid;
  } catch (e) {
    return "usr_guest_" + Math.random().toString(36).substring(2, 8);
  }
};

const STORAGE_KEY = "danang_re_threads";
const ACTIVE_THREAD_KEY = "danang_re_active_thread_id";
const API_BASE = import.meta.env.VITE_API_BASE || "";
const REQUIRED_PIN = import.meta.env.VITE_ACCESS_PIN || "123456";
const PIN_AUTH_KEY = "danang_bds_pin_verified";

function TenantSupportPanel({ onNavigate }) {
  const [form, setForm] = useState({
    tenant_name: "", email: "", phone: "", property_id: "", unit: "", subject: "", message: ""
  });
  const [result, setResult] = useState(null);
  const [threadId, setThreadId] = useState(null);
  const [history, setHistory] = useState(null);
  const historyRequest = useRef(null);
  const [metrics, setMetrics] = useState(null);
  const [tickets, setTickets] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [adminKey, setAdminKey] = useState("");
  const [dashboardError, setDashboardError] = useState("");
  const [staffName, setStaffName] = useState("");
  const [pendingAction, setPendingAction] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadDashboard = async () => {
    setDashboardError("");
    try {
      const headers = adminKey ? { "X-Admin-Key": adminKey } : {};
      const [metricsResponse, ticketsResponse, alertsResponse] = await Promise.all([
        fetch(`${API_BASE}/api/tenant/sla/metrics`, { headers }),
        fetch(`${API_BASE}/api/tenant/tickets?limit=8`, { headers }),
        fetch(`${API_BASE}/api/tenant/sla/alerts`, { headers })
      ]);
      const responses = [metricsResponse, ticketsResponse, alertsResponse];
      if (responses.some((response) => response.status === 401)) {
        throw new Error("Nhập khóa quản trị để xem ticket và cảnh báo SLA.");
      }
      if (responses.some((response) => !response.ok)) throw new Error("Không tải được dữ liệu SLA.");
      const [metricsPayload, ticketsPayload, alertsPayload] = await Promise.all(
        responses.map((response) => response.json())
      );
      setMetrics(metricsPayload.data);
      setTickets(ticketsPayload.data);
      setAlerts(alertsPayload.data);
    } catch (dashboardLoadError) {
      setMetrics(null);
      setTickets([]);
      setAlerts([]);
      setDashboardError(dashboardLoadError.message);
    }
  };

  useEffect(() => { loadDashboard(); }, []);
  useEffect(() => () => historyRequest.current?.abort(), []);

  const loadHistory = async (ticketId) => {
    historyRequest.current?.abort();
    const request = new AbortController();
    historyRequest.current = request;
    setHistory({ ticketId });
    try {
      const response = await fetch(`${API_BASE}/api/tenant/tickets/${ticketId}/history`, {
        headers: { "X-Admin-Key": adminKey },
        signal: request.signal
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || "Không tải được lịch sử hỗ trợ.");
      if (!request.signal.aborted) setHistory({ ticketId, ...payload.data });
    } catch (historyError) {
      if (!request.signal.aborted) setHistory({ ticketId, error: historyError.message });
    }
  };

  const applyHumanAction = async (ticketId, action) => {
    const approvedBy = staffName.trim();
    if (approvedBy.length < 2) {
      setDashboardError("Nhập tên nhân viên trước khi cập nhật ticket.");
      return;
    }
    setPendingAction(ticketId);
    setDashboardError("");
    try {
      const headers = { "Content-Type": "application/json" };
      if (adminKey) headers["X-Admin-Key"] = adminKey;
      const response = await fetch(`${API_BASE}/api/tenant/tickets/${ticketId}/human-action`, {
        method: "POST",
        headers,
        body: JSON.stringify({ approved_by: approvedBy, action })
      });
      if (!response.ok) throw new Error("Không cập nhật được ticket. Kiểm tra khóa quản trị và thử lại.");
      await loadDashboard();
    } catch (actionError) {
      setDashboardError(actionError.message);
    } finally {
      setPendingAction(null);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch(`${API_BASE}/api/tenant/intake`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, channel: "web", ...(threadId && { thread_id: threadId }) })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || "Không thể tạo ticket");
      setResult(payload.data);
      if (payload.data.ticket.verification_passed) setThreadId(payload.data.ticket.thread_id);
      setForm((current) => ({ ...current, subject: "", message: "" }));
      await loadDashboard();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="tenant-view">
      <div className="admin-header">
        <div>
          <h2>Tenant Support & SLA Assurance</h2>
          <p>Tiếp nhận sự cố, tra cứu chính sách thuê và theo dõi SLA có human oversight.</p>
        </div>
        <div className="header-nav">
          <button className="nav-tab-btn" onClick={() => onNavigate("chat")}><MessageSquare size={14} /> Tư vấn BĐS</button>
          <button className="nav-tab-btn" onClick={() => onNavigate("due_diligence")}><ShieldCheck size={14} /> Thẩm Định BĐS</button>
          <button className="nav-tab-btn active"><LifeBuoy size={14} /> Tenant Support</button>
          <button className="nav-tab-btn" onClick={() => onNavigate("admin_legal")}><Scale size={14} /> Quản trị</button>
        </div>
      </div>
      <div className="tenant-metrics">
        {[
          ["Tổng ticket", metrics?.total ?? 0, <FileText size={20} />],
          ["Đang xử lý", metrics?.active ?? 0, <Clock size={20} />],
          ["Chờ nhân viên", metrics?.awaiting_human ?? 0, <ShieldCheck size={20} />],
          ["Vi phạm SLA", metrics?.breached ?? 0, <AlertCircle size={20} />]
        ].map(([label, value, icon]) => (
          <div className="tenant-metric-card" key={label}>{icon}<div><span>{label}</span><strong>{value}</strong></div></div>
        ))}
        <button className="tenant-refresh" onClick={loadDashboard} title="Làm mới"><RefreshCw size={16} /></button>
      </div>
      <div className="tenant-grid">
        <form className="tenant-form" onSubmit={submit}>
          <h3>Gửi yêu cầu hỗ trợ</h3>
          <div className="tenant-form-row">
            <label>Họ tên<input value={form.tenant_name} onChange={(e) => setForm({ ...form, tenant_name: e.target.value })} /></label>
            <label>Căn hộ<input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="A-1203" /></label>
          </div>
          <div className="tenant-form-row">
            <label>Email<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
            <label>Điện thoại<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
          </div>
          <label>Tiêu đề<input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Ví dụ: Rò nước trong căn hộ" /></label>
          <label>Nội dung<textarea required rows="6" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></label>
          <button className="btn-book" disabled={loading}>{loading ? "Đang phân loại và tạo ticket..." : threadId ? "Gửi cập nhật" : "Gửi yêu cầu"}</button>
          {threadId && (
            <button type="button" className="nav-tab-btn" disabled={loading} onClick={() => { setThreadId(null); setResult(null); }}>
              Bắt đầu yêu cầu mới
            </button>
          )}
          {error && <div className="tenant-error">{error}</div>}
          {result && (
            <div className={`tenant-result urgency-${result.ticket.urgency}`}>
              <strong>{result.ticket.id} · {result.ticket.intent} · {result.ticket.urgency}</strong>
              <p style={{ whiteSpace: "pre-line" }}>{result.reply}</p>
              <small>Luồng: {result.supervisor_route.join(" → ")}</small>
            </div>
          )}
        </form>
        <div className="tenant-ticket-list">
          <h3>Ticket gần đây</h3>
          <form className="tenant-form" onSubmit={(event) => { event.preventDefault(); loadDashboard(); }}>
            <label>Khóa quản trị<input type="password" value={adminKey} onChange={(event) => {
              historyRequest.current?.abort();
              setHistory(null);
              setAdminKey(event.target.value);
            }} /></label>
            <label>Tên nhân viên<input maxLength={120} value={staffName} onChange={(event) => setStaffName(event.target.value)} /></label>
            <button className="btn-book">Tải dashboard</button>
          </form>
          {dashboardError && <p className="tenant-error" role="alert">{dashboardError}</p>}
          {alerts.length > 0 && (
            <ul aria-label="Cảnh báo SLA">
              {alerts.map((alert) => (
                <li key={alert.ticket_id}>{alert.ticket_id} · {alert.type === "breached" ? "Vi phạm SLA" : "Sắp đến hạn SLA"}</li>
              ))}
            </ul>
          )}
          {metrics && tickets.length === 0 && <p className="tenant-empty">Chưa có ticket.</p>}
          {tickets.map((ticket) => (
            <article key={ticket.id}>
              <div><strong>{ticket.id}</strong><span className={`tenant-pill urgency-${ticket.urgency}`}>{ticket.urgency}</span></div>
              <p>{ticket.subject || ticket.description}</p>
              <small>{ticket.intent} · {ticket.status} · SLA {new Date(ticket.sla_due_at).toLocaleString("vi-VN")}</small>
              {adminKey && (
                <button type="button" className="nav-tab-btn" onClick={() => loadHistory(ticket.id)}>
                  Xem lịch sử
                </button>
              )}
              {history?.ticketId === ticket.id && (
                <section aria-label="Lịch sử hỗ trợ" aria-live="polite">
                  {history.error && <p className="tenant-error">{history.error}</p>}
                  {!history.error && !history.turns && <p>Đang tải lịch sử…</p>}
                  {history.has_earlier && <p>Đang hiển thị 50 lượt gần nhất.</p>}
                  {history.turns?.map((turn) => (
                    <div key={turn.ticket_id}>
                      <small>{turn.ticket_id} · {turn.channel} · {new Date(turn.created_at).toLocaleString("vi-VN")}</small>
                      <p><strong>Người thuê</strong> {turn.subject && `${turn.subject} · `}{turn.message}</p>
                      {turn.assistant_reply && <p style={{ whiteSpace: "pre-line" }}><strong>Trợ lý</strong> {turn.assistant_reply}</p>}
                    </div>
                  ))}
                </section>
              )}
              {ticket.status === "awaiting_human" && (
                <button className="nav-tab-btn" disabled={pendingAction !== null} onClick={() => applyHumanAction(ticket.id, "approve")}>Nhận xử lý</button>
              )}
              {ticket.status === "in_progress" && (
                <button className="nav-tab-btn" disabled={pendingAction !== null} onClick={() => applyHumanAction(ticket.id, "resolve")}>Hoàn tất</button>
              )}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [userId] = useState(() => getOrCreateUserId());
  // Lớp bảo vệ mã PIN cho 5 người dùng nội bộ
  const [isPinVerified, setIsPinVerified] = useState(() => {
    try {
      return localStorage.getItem(PIN_AUTH_KEY) === "true";
    } catch (e) {
      return false;
    }
  });
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");

  const handleVerifyPin = (e) => {
    e.preventDefault();
    if (pinInput.trim() === REQUIRED_PIN) {
      try {
        localStorage.setItem(PIN_AUTH_KEY, "true");
      } catch (err) {
        console.error(err);
      }
      setIsPinVerified(true);
      setPinError("");
    } else {
      setPinError("Mã PIN không chính xác. Vui lòng kiểm tra lại!");
    }
  };
  // Navigation: "chat" | "tenant" | "due_diligence_history" | "admin_legal"
  const [activeTab, setActiveTab] = useState("chat");
  // Admin Sub-Navigation: "legal" | "agentops"
  const [adminSubTab, setAdminSubTab] = useState("legal");
  // Mobile Sidebar Drawer Toggle
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Quản lý Ví và Ngân Sách Cá Nhân Người Dùng
  const [userWallet, setUserWallet] = useState(null);
  const [showTopupModal, setShowTopupModal] = useState(false);

  // 1. Quản lý danh sách threads & thread đang active
  const [threads, setThreads] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.error("Lỗi đọc threads từ localStorage:", e);
    }
    return [createNewThreadObject()];
  });

  const [activeThreadId, setActiveThreadId] = useState(() => {
    try {
      const savedActive = localStorage.getItem(ACTIVE_THREAD_KEY);
      if (savedActive) return savedActive;
    } catch (e) {
      console.error(e);
    }
    return "";
  });

  useEffect(() => {
    if (!activeThreadId && threads.length > 0) {
      setActiveThreadId(threads[0].id);
    }
  }, [threads, activeThreadId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(threads));
    } catch (e) {
      console.error("Lỗi lưu threads:", e);
    }
  }, [threads]);

  useEffect(() => {
    if (activeThreadId) {
      localStorage.setItem(ACTIVE_THREAD_KEY, activeThreadId);
    }
  }, [activeThreadId]);

  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];
  const messages = activeThread?.messages || [];

  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [selectedProperty, setSelectedProperty] = useState(null);
  const [leadForm, setLeadForm] = useState({ name: "", phone: "", note: "" });
  const [leadSuccess, setLeadSuccess] = useState(false);

  // Quản lý Modal Thẩm Định Chuyên Sâu Bất Động Sản (Milestone 4)
  const [isDueDiligenceOpen, setIsDueDiligenceOpen] = useState(false);
  const [selectedDueDiligenceProperty, setSelectedDueDiligenceProperty] = useState(null);
  const [showDueDiligenceSettings, setShowDueDiligenceSettings] = useState(false);
  const [historyReviewData, setHistoryReviewData] = useState(null);

  const handleOpenDueDiligence = (prop) => {
    setSelectedDueDiligenceProperty(prop);
    setHistoryReviewData(null);
    setIsDueDiligenceOpen(true);
  };

  const handleCloseDueDiligence = () => {
    setIsDueDiligenceOpen(false);
    setSelectedDueDiligenceProperty(null);
    setHistoryReviewData(null);
  };

  // Drawer căn cứ pháp lý
  const [activeDrawerCitations, setActiveDrawerCitations] = useState(null);
  const [selectedCitationIndex, setSelectedCitationIndex] = useState(1);

  // Đính kèm file hợp đồng rà soát trong Chat
  const [attachedContract, setAttachedContract] = useState(null);
  const [uploadingContract, setUploadingContract] = useState(false);
  const contractFileInputRef = useRef(null);

  // AgentOps: Giám sát hạn mức ngân sách của Thread đang chọn
  const [threadBudget, setThreadBudget] = useState(null);

  const fetchThreadBudget = async (threadId) => {
    if (!threadId) return;
    try {
      const res = await fetch(`${API_BASE}/api/agentops/thread/${threadId}/budget`);
      if (res.ok) {
        const data = await res.json();
        setThreadBudget(data);
      }
    } catch (e) {
      console.warn("Lỗi tải thông tin ngân sách thread:", e);
    }
  };

  useEffect(() => {
    if (activeThreadId) {
      fetchThreadBudget(activeThreadId);
    }
  }, [activeThreadId]);

  const handleContractFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingContract(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch(`${API_BASE}/api/contract/upload`, {
        method: "POST",
        body: formData
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Không thể đọc file hợp đồng");

      if (data.is_contract === false) {
        alert(`⚠️ Chú ý: Tệp "${file.name}" dường như không phải hợp đồng hay thỏa thuận mua bán/đặt cọc BĐS. Trợ lý AI sẽ kiểm tra và từ chối thẩm định nếu không đúng định dạng hợp đồng.`);
      }

      setAttachedContract({
        name: file.name,
        size: (file.size / 1024).toFixed(1) + " KB",
        content: data.content,
        isContract: data.is_contract
      });
    } catch (err) {
      alert("Lỗi tải file hợp đồng: " + err.message);
    } finally {
      setUploadingContract(false);
      if (contractFileInputRef.current) contractFileInputRef.current.value = "";
    }
  };

  // Quản trị tài liệu pháp lý (Admin)
  const [legalDocs, setLegalDocs] = useState([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [adminMessage, setAdminMessage] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const fileInputRef = useRef(null);

  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, loading]);

  // Load thông tin ví người dùng và hạn mức 5.000đ mỗi ngày
  const fetchUserWallet = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/user/wallet?user_id=${encodeURIComponent(userId)}`);
      const data = await res.json();
      if (data && data.user_id) {
        setUserWallet(data);
      }
    } catch (err) {
      console.error("Lỗi tải thông tin ví người dùng:", err);
    }
  };

  useEffect(() => {
    if (userId) {
      fetchUserWallet();
    }
  }, [userId]);

  // Load danh sách tài liệu khi mở tab admin
  useEffect(() => {
    if (activeTab === "admin_legal") {
      fetchLegalDocs();
    }
  }, [activeTab]);

  const fetchLegalDocs = async () => {
    setLoadingDocs(true);
    try {
      const res = await fetch(`${API_BASE}/api/legal/documents`);
      const json = await res.json();
      if (json.success) {
        setLegalDocs(json.data || []);
      }
    } catch (err) {
      console.error("Lỗi tải danh sách tài liệu:", err);
    } finally {
      setLoadingDocs(false);
    }
  };

  const handleCreateNewThread = () => {
    const newThread = createNewThreadObject();
    setThreads((prev) => [newThread, ...prev]);
    setActiveThreadId(newThread.id);
    setInput("");
    setActiveTab("chat");
    setIsMobileSidebarOpen(false);
  };

  const handleDeleteThread = (e, threadIdToDelete) => {
    e.stopPropagation();
    setThreads((prev) => {
      const filtered = prev.filter((t) => t.id !== threadIdToDelete);
      if (filtered.length === 0) {
        const freshThread = createNewThreadObject();
        setActiveThreadId(freshThread.id);
        return [freshThread];
      }
      if (activeThreadId === threadIdToDelete) {
        setActiveThreadId(filtered[0].id);
      }
      return filtered;
    });
  };

  const updateActiveThreadMessages = (updateFn) => {
    setThreads((prev) =>
      prev.map((t) => {
        if (t.id !== activeThreadId) return t;
        const updatedMsgs = updateFn(t.messages);
        let title = t.title;
        if (title === "Cuộc trò chuyện mới" && updatedMsgs.length > 1) {
          const firstUserMsg = updatedMsgs.find((m) => m.sender === "user");
          if (firstUserMsg && firstUserMsg.text) {
            title = firstUserMsg.text.length > 28
              ? firstUserMsg.text.substring(0, 28) + "..."
              : firstUserMsg.text;
          }
        }
        return { ...t, title, messages: updatedMsgs };
      })
    );
  };

  const handleSend = async (textToSend) => {
    let query = textToSend || input;
    if ((!query.trim() && !attachedContract) || loading || !activeThreadId) return;

    let userDisplayText = query;
    let backendPayloadText = query;

    if (attachedContract) {
      userDisplayText = `📄 **Đính kèm hợp đồng:** \`${attachedContract.name}\` (${attachedContract.size})\n\n${query || "Nhờ chuyên gia AI thẩm định các điều khoản, bẫy cọc và tính an toàn pháp lý của hợp đồng này."}`;
      backendPayloadText = `[HỢP ĐỒNG ĐÍNH KÈM TỪ TỆP: ${attachedContract.name}]\n${attachedContract.content}\n\n[YÊU CẦU CỦA KHÁCH HÀNG]:\n${query || "Nhờ chuyên gia thẩm định và chỉ ra các rủi ro, bẫy cọc, vi phạm pháp luật trong hợp đồng này giúp tôi."}`;
      setAttachedContract(null);
    }

    const userMsg = { sender: "user", text: userDisplayText, properties: [], citations: [] };
    let botMsg = {
      sender: "bot",
      text: "",
      properties: [],
      citations: [],
      a2aDebate: [],
      a2aVerdict: null,
      isThinking: true,
      thinkingStatus: "Đang phân tích yêu cầu...",
      thinkingHistory: ["Đang phân tích yêu cầu..."]
    };

    // Thêm câu hỏi người dùng và bubble bot đang suy nghĩ vào ngay lập tức
    updateActiveThreadMessages((prev) => [...prev, userMsg, botMsg]);
    setInput("");
    setLoading(true);

    try {
      const response = await fetch(`${API_BASE}/api/chat/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: backendPayloadText,
          thread_id: activeThreadId,
          user_id: userId
        }),
      });

      if (!response.body) throw new Error("Không nhận được luồng stream");

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split("\n\n");

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const raw = line.replace("data: ", "").trim();
            if (raw === "[DONE]") break;

            try {
              const data = JSON.parse(raw);
              if (data.type === "status") {
                botMsg.thinkingStatus = data.message;
                if (!botMsg.thinkingHistory) botMsg.thinkingHistory = [];
                if (!botMsg.thinkingHistory.includes(data.message)) {
                  botMsg.thinkingHistory.push(data.message);
                }
                updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...botMsg }]);
              } else if (data.type === "token") {
                botMsg.isThinking = false;
                botMsg.text += data.content;
                updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...botMsg }]);
              } else if (data.type === "properties") {
                botMsg.properties = data.data;
                updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...botMsg }]);
              } else if (data.type === "citations") {
                botMsg.citations = data.data;
                updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...botMsg }]);
              } else if (data.type === "hitl_approval_request") {
                botMsg.hitlRequest = data.data;
                botMsg.isThinking = false;
                updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...botMsg }]);
              } else if (data.type === "a2a_debate") {
                botMsg.a2aDebate = data.data;
                updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...botMsg }]);
              } else if (data.type === "a2a_verdict") {
                botMsg.a2aVerdict = data.data;
                updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...botMsg }]);
              } else if (data.type === "budget_update") {
                if (data.data) {
                  setThreadBudget(data.data);
                }
              } else if (data.type === "wallet_update") {
                if (data.data) {
                  setUserWallet(data.data);
                }
              } else if (data.type === "user_budget_exceeded") {
                botMsg.isThinking = false;
                botMsg.text = data.message;
                botMsg.isBudgetExceeded = true;
                if (data.wallet) {
                  setUserWallet(data.wallet);
                }
                updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...botMsg }]);
                setShowTopupModal(true);
              } else if (data.type === "error") {
                botMsg.isThinking = false;
                botMsg.text = "Lỗi xử lý: " + data.content;
                updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...botMsg }]);
              }
            } catch (err) {
              console.error("Parse JSON stream error:", err);
            }
          }
        }
      }
    } catch (error) {
      console.error("Lỗi gửi tin:", error);
      botMsg.isThinking = false;
      botMsg.text = "Dạ hiện tại không thể kết nối tới Backend FastAPI (cổng 8000). Anh/chị kiểm tra lại service nhé!";
      updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...botMsg }]);
    } finally {
      botMsg.isThinking = false;
      updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...botMsg, isThinking: false }]);
      setLoading(false);
    }
  };

  const handleHITLDecision = async (decision, editedArgs = null, rejectReason = null) => {
    if (loading || !activeThreadId) return;
    setLoading(true);

    // Xóa hitlRequest khỏi botMsg trước đó để ẩn nút duyệt
    updateActiveThreadMessages((prev) => {
      const copy = [...prev];
      for (let i = copy.length - 1; i >= 0; i--) {
        if (copy[i].hitlRequest) {
          copy[i] = { ...copy[i], hitlResolved: decision };
          break;
        }
      }
      return copy;
    });

    let followupMsg = {
      sender: "bot",
      text: "",
      properties: [],
      citations: [],
      isThinking: true,
      thinkingStatus: "Đang ghi nhận quyết định...",
      thinkingHistory: ["Đang ghi nhận quyết định..."]
    };
    updateActiveThreadMessages((prev) => [...prev, followupMsg]);

    try {
      const response = await fetch(`${API_BASE}/api/chat/hitl-decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          thread_id: activeThreadId,
          user_id: userId,
          decision: decision,
          edited_args: editedArgs,
          reject_message: rejectReason
        })
      });

      if (!response.body) throw new Error("Không nhận được response stream");
      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split("\n\n");
        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const raw = line.replace("data: ", "").trim();
            if (raw === "[DONE]") break;
            try {
              const data = JSON.parse(raw);
              if (data.type === "status") {
                followupMsg.thinkingStatus = data.message;
                if (!followupMsg.thinkingHistory) followupMsg.thinkingHistory = [];
                if (!followupMsg.thinkingHistory.includes(data.message)) {
                  followupMsg.thinkingHistory.push(data.message);
                }
                updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...followupMsg }]);
              } else if (data.type === "token") {
                followupMsg.isThinking = false;
                followupMsg.text += data.content;
                updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...followupMsg }]);
              } else if (data.type === "error") {
                followupMsg.isThinking = false;
                followupMsg.text = "Lỗi: " + data.content;
                updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...followupMsg }]);
              }
            } catch (err) {
              console.error(err);
            }
          }
        }
      }
    } catch (e) {
      followupMsg.isThinking = false;
      followupMsg.text = "Có lỗi xảy ra khi xác nhận: " + e.message;
      updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...followupMsg }]);
    } finally {
      followupMsg.isThinking = false;
      updateActiveThreadMessages((prev) => [...prev.slice(0, -1), { ...followupMsg, isThinking: false }]);
      setLoading(false);
    }
  };

  const handleBookVisit = (prop) => {
    setSelectedProperty(prop);
    setLeadSuccess(false);
    setLeadForm({ name: "", phone: "", note: "" });
  };

  const submitLead = async (e) => {
    e.preventDefault();
    if (!leadForm.name || !leadForm.phone) return;

    try {
      await fetch(`${API_BASE}/api/leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...leadForm,
          property_id: selectedProperty?.id || "general"
        })
      });
      setLeadSuccess(true);
      setTimeout(() => {
        setSelectedProperty(null);
        setLeadSuccess(false);
      }, 2000);
    } catch (err) {
      alert("Lỗi gửi liên hệ: " + err.message);
    }
  };

  // Mở Drawer hiển thị căn cứ pháp lý
  const handleOpenCitation = (index, citationsList) => {
    setActiveDrawerCitations(citationsList);
    setSelectedCitationIndex(index);
  };

  // Helper thay thế citations [1], [2] thành interactive badge button trong các phần tử React
  const replaceCitations = (node, citations) => {
    if (typeof node === "string") {
      const parts = node.split(/(\[\d+\])/g);
      if (parts.length === 1) return node;
      return parts.map((part, i) => {
        const m = part.match(/^\[(\d+)\]$/);
        if (m) {
          const num = parseInt(m[1], 10);
          const hasMatchingCitation = Array.isArray(citations) && citations.some((c) => (c.index || 0) === num);
          if (hasMatchingCitation) {
            return (
              <button
                key={i}
                className="citation-badge"
                onClick={() => handleOpenCitation(num, citations)}
                title="Bấm để xem căn cứ pháp lý đối chiếu"
              >
                [{num}]
              </button>
            );
          }
        }
        return part;
      });
    }
    if (React.isValidElement(node) && node.props && node.props.children) {
      return React.cloneElement(node, {}, replaceCitations(node.props.children, citations));
    }
    if (Array.isArray(node)) {
      return node.map((child, idx) => (
        <React.Fragment key={idx}>
          {replaceCitations(child, citations)}
        </React.Fragment>
      ));
    }
    return node;
  };

  const createMarkdownComponents = (citations) => ({
    table: ({ node, ...props }) => (
      <div className="markdown-table-wrapper">
        <table className="markdown-table" {...props} />
      </div>
    ),
    th: ({ node, children, ...props }) => (
      <th {...props}>{replaceCitations(children, citations)}</th>
    ),
    td: ({ node, children, ...props }) => (
      <td {...props}>{replaceCitations(children, citations)}</td>
    ),
    p: ({ node, children, ...props }) => (
      <p {...props}>{replaceCitations(children, citations)}</p>
    ),
    li: ({ node, children, ...props }) => (
      <li {...props}>{replaceCitations(children, citations)}</li>
    ),
    h1: ({ node, children, ...props }) => (
      <h1 {...props}>{replaceCitations(children, citations)}</h1>
    ),
    h2: ({ node, children, ...props }) => (
      <h2 {...props}>{replaceCitations(children, citations)}</h2>
    ),
    h3: ({ node, children, ...props }) => (
      <h3 {...props}>{replaceCitations(children, citations)}</h3>
    ),
    h4: ({ node, children, ...props }) => (
      <h4 {...props}>{replaceCitations(children, citations)}</h4>
    ),
    strong: ({ node, children, ...props }) => (
      <strong {...props}>{replaceCitations(children, citations)}</strong>
    ),
    em: ({ node, children, ...props }) => (
      <em {...props}>{replaceCitations(children, citations)}</em>
    ),
    blockquote: ({ node, children, ...props }) => (
      <blockquote className="markdown-blockquote" {...props}>
        {replaceCitations(children, citations)}
      </blockquote>
    ),
    a: ({ node, children, href, ...props }) => (
      <a href={href} target="_blank" rel="noopener noreferrer" className="markdown-link" {...props}>
        {replaceCitations(children, citations)}
      </a>
    )
  });

  // Render text có chèn các badge trích dẫn [1], [2] tương tác, trạng thái đang suy nghĩ và hiệu ứng stream cursor
  const renderMessageContent = (msg, isStreaming = false) => {
    // 1. Trạng thái Đang suy nghĩ / Xử lý: khi bot message chưa nhận được text đầu tiên và đang ở trạng thái thinking (và không có hitlRequest)
    if ((msg.isThinking || !msg.text) && !msg.hitlRequest) {
      const currentStatus = msg.thinkingStatus || "Đang phân tích yêu cầu...";
      const history = msg.thinkingHistory || [currentStatus];

      return (
        <div className="thinking-card-wrapper">
          <div className="thinking-status-box">
            <div className="thinking-status-header">
              <div className="thinking-icon-pulse">
                <Sparkles size={16} className="sparkle-icon" />
              </div>
              <div className="thinking-status-details">
                <span className="thinking-status-title">Agent Workflow</span>
                <span className="thinking-status-desc">{currentStatus}</span>
              </div>
              <div className="thinking-spinner">
                <Loader2 size={16} className="spin-icon" />
              </div>
            </div>

            {history.length > 1 && (
              <div className="thinking-steps-track">
                {history.map((step, sIdx) => {
                  const isCurrent = sIdx === history.length - 1;
                  return (
                    <div key={sIdx} className={`thinking-step-item ${isCurrent ? "current" : "completed"}`}>
                      <div className="step-indicator">
                        {isCurrent ? <span className="step-dot-active" /> : <Check size={11} />}
                      </div>
                      <span className="step-text">{step}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      );
    }

    const citations = msg.citations || [];

    // Nút footer chỉ hiển thị khi có citations hợp lệ VÀ tin nhắn thực sự có chứa trích dẫn pháp lý
    const hasCitationsInText = msg.text ? /\[\d+\]/.test(msg.text) : false;
    const hasValidCitations = citations.length > 0 && hasCitationsInText;

    return (
      <div>
        {msg.text && (
          <div className="bubble bot-bubble">
            <div className="markdown-body">
              <ReactMarkdown
                remarkPlugins={[remarkGfm, remarkBreaks]}
                components={createMarkdownComponents(citations)}
              >
                {msg.text}
              </ReactMarkdown>
              {isStreaming && <span className="streaming-cursor" />}
            </div>
          </div>
        )}

        {/* Nút footer xem căn cứ pháp lý chỉ hiện khi message thực sự có trích dẫn pháp lý và đã stream xong */}
        {hasValidCitations && !isStreaming && (
          <button
            className="citations-footer-btn"
            onClick={() => handleOpenCitation(citations[0]?.index || 1, citations)}
          >
            <Scale size={14} /> Xem {citations.length} căn cứ pháp lý đã trích dẫn
          </button>
        )}

        {/* Thẻ xác nhận đặt lịch xem nhà qua Human-In-The-Loop */}
        {msg.hitlRequest && (
          <div className="hitl-approval-card">
            <div className="hitl-header">
              <CheckCircle2 size={18} className="hitl-icon" />
              <h4>
                {msg.hitlResolved === "approve"
                  ? "Đã xác nhận đặt lịch xem nhà"
                  : msg.hitlResolved === "reject"
                  ? "Đã hủy yêu cầu đặt lịch"
                  : "Xác nhận thông tin đặt lịch xem nhà"}
              </h4>
            </div>
            <p className="hitl-description">
              {msg.hitlResolved
                ? "Thông tin đặt lịch đã được gửi xử lý:"
                : "Vui lòng kiểm tra lại thông tin dưới đây trước khi trợ lý lưu vào hệ thống:"}
            </p>
            {msg.hitlRequest.action_requests?.map((act, actIdx) => (
              <div key={actIdx} className="hitl-action-details">
                <div className="hitl-row">
                  <span className="hitl-label">Khách hàng:</span>
                  <span className="hitl-val">{act.args?.name || "Chưa rõ"}</span>
                </div>
                <div className="hitl-row">
                  <span className="hitl-label">Số điện thoại:</span>
                  <span className="hitl-val">{act.args?.phone || "Chưa rõ"}</span>
                </div>
                <div className="hitl-row">
                  <span className="hitl-label">Thời gian:</span>
                  <span className="hitl-val hitl-time">{act.args?.viewing_time || "Chưa rõ"}</span>
                </div>
                <div className="hitl-row">
                  <span className="hitl-label">BĐS quan tâm:</span>
                  <span className="hitl-val">{act.args?.property_title || "Theo trao đổi"}</span>
                </div>
                {act.args?.note && (
                  <div className="hitl-row">
                    <span className="hitl-label">Ghi chú:</span>
                    <span className="hitl-val">{act.args?.note}</span>
                  </div>
                )}
              </div>
            ))}
            {!msg.hitlResolved && (
              <div className="hitl-actions">
                <button
                  type="button"
                  className="btn-hitl-approve"
                  disabled={loading}
                  onClick={() => handleHITLDecision("approve", msg.hitlRequest.action_requests?.[0]?.args)}
                >
                  <Check size={16} /> Xác nhận & Đặt lịch ngay
                </button>
                <button
                  type="button"
                  className="btn-hitl-reject"
                  disabled={loading}
                  onClick={() => handleHITLDecision("reject", null, "Khách hàng đổi ý, không muốn đặt lịch nữa.")}
                >
                  <X size={16} /> Hủy bỏ
                </button>
              </div>
            )}
          </div>
        )}

        {/* Khối hiển thị Hội đồng A2A War Room (Debate turns & Verdict) */}
        {(msg.a2aDebate?.length > 0 || msg.a2aVerdict) && (
          <div className="a2a-war-room-container">
            <div className="a2a-war-room-header">
              <div className="a2a-title-wrap">
                <Users size={18} className="a2a-war-room-icon" />
                <h4>Hội đồng A2A War Room Thẩm định & Phản biện</h4>
              </div>
              <span className="a2a-live-badge">Đa Tác tử Đồng thuận</span>
            </div>

            {/* Danh sách các phát biểu của chuyên gia */}
            {msg.a2aDebate?.length > 0 && (
              <div className="a2a-debate-list">
                {msg.a2aDebate.map((turn, tIdx) => {
                  const speakerMeta = {
                    planner: { label: "Điều phối Hội đồng", icon: <Sparkles size={14} />, badgeClass: "speaker-planner" },
                    property_expert: { label: "Chuyên viên BĐS Đà Nẵng", icon: <Building2 size={14} />, badgeClass: "speaker-property" },
                    financial_analyst: { label: "Chuyên gia Tín dụng & Dòng tiền", icon: <Landmark size={14} />, badgeClass: "speaker-finance" },
                    legal_advisor: { label: "Cố vấn Pháp lý BĐS", icon: <Scale size={14} />, badgeClass: "speaker-legal" },
                    adversarial_critic: { label: "Tác tử Phản biện Rủi ro", icon: <ShieldAlert size={14} />, badgeClass: "speaker-critic" },
                    council_synthesizer: { label: "Nghị Quyết Hội Đồng", icon: <CheckCircle2 size={14} />, badgeClass: "speaker-synthesizer" }
                  }[turn.speaker] || { label: turn.speaker, icon: <Activity size={14} />, badgeClass: "speaker-default" };

                  return (
                    <div key={tIdx} className={`a2a-debate-turn ${speakerMeta.badgeClass}-border`}>
                      <div className="a2a-turn-header">
                        <span className={`a2a-speaker-tag ${speakerMeta.badgeClass}`}>
                          {speakerMeta.icon}
                          {speakerMeta.label}
                        </span>
                        <span className="a2a-turn-title">{turn.title}</span>
                      </div>
                      <p className="a2a-turn-content">{turn.content}</p>
                      {turn.key_points?.length > 0 && (
                        <div className="a2a-key-points">
                          {turn.key_points.map((kp, kIdx) => (
                            <span key={kIdx} className="a2a-kp-pill">• {kp}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Thẻ Nghị Quyết Hội Đồng (Council Verdict Card) */}
            {msg.a2aVerdict && (
              <div className={`a2a-verdict-card status-${msg.a2aVerdict.overall_feasibility}`}>
                <div className="a2a-verdict-top">
                  <div className="a2a-verdict-score-box">
                    <span className="a2a-score-val">{msg.a2aVerdict.feasibility_score}</span>
                    <span className="a2a-score-max">/100</span>
                    <span className="a2a-score-label">Điểm An toàn</span>
                  </div>
                  <div className="a2a-verdict-info">
                    <div className="a2a-status-row">
                      <span className={`a2a-verdict-badge badge-${msg.a2aVerdict.overall_feasibility}`}>
                        {msg.a2aVerdict.overall_feasibility === "feasible"
                          ? "✅ Phương án Khả thi"
                          : msg.a2aVerdict.overall_feasibility === "caution_required"
                          ? "⚠️ Cần Thận Trọng Cao"
                          : "🚨 Rủi ro Cao"}
                      </span>
                    </div>
                    <p className="a2a-verdict-summary">{msg.a2aVerdict.summary_recommendation}</p>
                  </div>
                </div>

                {/* Các khuyến nghị Checklist hành động */}
                {msg.a2aVerdict.action_checklist?.length > 0 && (
                  <div className="a2a-checklist-box">
                    <h5>📋 Khuyến nghị Hành động từ Hội đồng:</h5>
                    <ul>
                      {msg.a2aVerdict.action_checklist.map((act, aIdx) => (
                        <li key={aIdx}>{act}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Nút mở Modal nạp tiền khi bot thông báo hết hạn mức */}
        {(msg.isBudgetExceeded || msg.text?.includes("[Hết hạn mức]")) && !isStreaming && (
          <div className="budget-exceeded-cta-box">
            <button
              type="button"
              className="btn-msg-topup"
              onClick={() => setShowTopupModal(true)}
            >
              <Wallet size={15} /> Nạp Thêm Tiền Vào Ví Ngay
            </button>
          </div>
        )}
      </div>
    );
  };

  // ==================== CÁC HÀM XỬ LÝ ADMIN TÀI LIỆU ====================
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setAdminMessage({ type: "info", text: `Đang upload & chuyển đổi "${file.name}" sang Markdown...` });

    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch(`${API_BASE}/api/legal/upload`, {
        method: "POST",
        body: formData
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Upload thất bại");

      setAdminMessage({
        type: "success",
        text: `Đã tải lên và chuẩn hóa thành công: "${file.name}". Vui lòng bấm "Nạp Vector" để nạp vào Qdrant.`
      });
      fetchLegalDocs();
    } catch (err) {
      setAdminMessage({ type: "error", text: "Lỗi upload: " + err.message });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleIndexDoc = async (docId) => {
    setAdminMessage({ type: "info", text: "Đang cắt đoạn theo Điều/Khoản và tính embeddings nạp vào Qdrant..." });
    try {
      const res = await fetch(`${API_BASE}/api/legal/documents/${docId}/index`, {
        method: "POST"
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Index thất bại");

      setAdminMessage({ type: "success", text: data.message });
      fetchLegalDocs();
    } catch (err) {
      setAdminMessage({ type: "error", text: "Lỗi index: " + err.message });
    }
  };

  const handleDeleteDoc = async (docId, title) => {
    if (!window.confirm(`Bạn có chắc chắn muốn xóa tài liệu: "${title}" cùng toàn bộ vector liên quan?`)) return;

    try {
      const res = await fetch(`${API_BASE}/api/legal/documents/${docId}`, {
        method: "DELETE"
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Xóa thất bại");

      setAdminMessage({ type: "success", text: "Đã xóa tài liệu thành công!" });
      fetchLegalDocs();
    } catch (err) {
      setAdminMessage({ type: "error", text: "Lỗi xóa: " + err.message });
    }
  };

  const handlePreviewDoc = async (docId, title) => {
    try {
      const res = await fetch(`${API_BASE}/api/legal/documents/${docId}/preview`);
      const data = await res.json();
      if (data.success) {
        setPreviewDoc({ id: docId, title, content: data.data.content });
      }
    } catch (err) {
      alert("Lỗi tải bản xem trước: " + err.message);
    }
  };

  if (!isPinVerified) {
    return (
      <div style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#0f172a",
        padding: "20px",
        fontFamily: "Inter, system-ui, -apple-system, sans-serif"
      }}>
        <div style={{
          backgroundColor: "#1e293b",
          border: "1px solid #334155",
          borderRadius: "16px",
          padding: "36px 32px",
          maxWidth: "420px",
          width: "100%",
          boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.5)",
          textAlign: "center",
          color: "#f8fafc"
        }}>
          <div style={{
            width: "56px",
            height: "56px",
            borderRadius: "14px",
            backgroundColor: "rgba(37, 99, 235, 0.15)",
            color: "#38bdf8",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: "20px"
          }}>
            <Lock size={28} />
          </div>
          <h2 style={{ fontSize: "20px", fontWeight: "700", marginBottom: "8px" }}>
            Xác Thực Quyền Truy Cập
          </h2>
          <p style={{ fontSize: "13px", color: "#94a3b8", marginBottom: "24px", lineHeight: "1.5" }}>
            Hệ thống AI Bất động sản Đà Nẵng đang hoạt động ở chế độ nội bộ. Vui lòng nhập mã PIN bảo mật để tiếp tục.
          </p>
          <form onSubmit={handleVerifyPin}>
            <input
              type="password"
              placeholder="Nhập mã PIN..."
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value);
                setPinError("");
              }}
              autoFocus
              style={{
                width: "100%",
                padding: "12px 16px",
                borderRadius: "10px",
                border: pinError ? "1px solid #ef4444" : "1px solid #475569",
                backgroundColor: "#0f172a",
                color: "#fff",
                fontSize: "16px",
                textAlign: "center",
                letterSpacing: "4px",
                outline: "none",
                marginBottom: "12px",
                boxSizing: "border-box"
              }}
            />
            {pinError && (
              <p style={{ color: "#ef4444", fontSize: "12px", marginBottom: "16px" }}>
                {pinError}
              </p>
            )}
            <button
              type="submit"
              style={{
                width: "100%",
                padding: "12px",
                borderRadius: "10px",
                backgroundColor: "#2563eb",
                color: "#fff",
                fontWeight: "600",
                fontSize: "14px",
                border: "none",
                cursor: "pointer",
                transition: "all 0.2s"
              }}
            >
              Mở Khóa Hệ Thống
            </button>
          </form>
          <div style={{ marginTop: "24px", fontSize: "11px", color: "#64748b" }}>
            Bảo mật nội bộ • Giới hạn 5 người dùng
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      {/* Mobile Backdrop for Sidebar Drawer */}
      {isMobileSidebarOpen && (
        <div
          className="sidebar-backdrop active"
          onClick={() => setIsMobileSidebarOpen(false)}
        />
      )}

      {/* Sidebar (Desktop cố định, Mobile dạng Drawer) */}
      <div className={`sidebar ${isMobileSidebarOpen ? "mobile-open" : ""}`}>
        <div className="brand-header">
          <div className="brand-header-left">
            <div className="brand-badge">
              <Building2 size={24} />
            </div>
            <div>
              <div className="brand-title">Đà Nẵng BĐS & Luật AI</div>
              <div className="brand-subtitle">Tư vấn Nhà đất & Pháp lý</div>
            </div>
          </div>
          <button
            className="btn-close-sidebar-mobile"
            onClick={() => setIsMobileSidebarOpen(false)}
            title="Đóng menu"
          >
            <X size={20} />
          </button>
        </div>

        {/* Quản lý Thread */}
        <div className="thread-section">
          <button className="btn-new-thread" onClick={handleCreateNewThread}>
            <Plus size={16} /> Tạo đoạn chat mới
          </button>

          <div className="threads-header">
            <span>Lịch sử hội thoại</span>
          </div>

          <div className="thread-list">
            {threads.map((t) => (
              <div
                key={t.id}
                className={`thread-item ${t.id === activeThreadId ? "active" : ""}`}
                onClick={() => {
                  setActiveThreadId(t.id);
                  setActiveTab("chat");
                  setIsMobileSidebarOpen(false);
                }}
              >
                <div className="thread-info">
                  <MessageSquare size={14} style={{ flexShrink: 0 }} />
                  <span className="thread-title">{t.title}</span>
                </div>
                {threads.length > 1 && (
                  <button
                    className="btn-delete-thread"
                    title="Xóa hội thoại"
                    onClick={(e) => handleDeleteThread(e, t.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Gợi ý tìm nhanh & Câu hỏi pháp lý */}
        <div className="quick-prompts">
          <h4>Gợi ý tra cứu nhanh</h4>
          <button
            className="prompt-btn prompt-btn-highlight"
            onClick={() => {
              setActiveTab("tenant");
              setIsMobileSidebarOpen(false);
            }}
          >
            🛟 Báo sự cố & theo dõi SLA
          </button>
          <button
            className="prompt-btn prompt-btn-highlight"
            onClick={() => {
              setActiveTab("chat");
              setIsMobileSidebarOpen(false);
              handleSend("Tôi muốn đặt lịch xem nhà tại dự án Monarchy Sơn Trà");
            }}
          >
            📅 Đặt lịch xem căn hộ Monarchy
          </button>
          <button
            className="prompt-btn"
            onClick={() => {
              setActiveTab("chat");
              setIsMobileSidebarOpen(false);
              handleSend("Kiểm tra giúp tôi các lịch hẹn xem nhà đã đặt");
            }}
          >
            📋 Xem lại các lịch đã hẹn
          </button>
          <button
            className="prompt-btn"
            onClick={() => {
              setActiveTab("chat");
              setIsMobileSidebarOpen(false);
              handleSend(SAMPLE_CONTRACT_PROMPT);
            }}
          >
            ⚖️ Rà soát Hợp đồng cọc mẫu (bẫy cọc 15%)
          </button>
          <button
            className="prompt-btn"
            onClick={() => {
              setActiveTab("chat");
              setIsMobileSidebarOpen(false);
              handleSend("Người nước ngoài có được mua và sở hữu căn hộ chung cư tại Đà Nẵng không?");
            }}
          >
            📜 Người nước ngoài mua chung cư ĐN
          </button>
          <button
            className="prompt-btn"
            onClick={() => {
              setActiveTab("chat");
              setIsMobileSidebarOpen(false);
              handleSend("Tìm mua căn hộ 2 phòng ngủ Sơn Trà view biển dưới 3.5 tỷ");
            }}
          >
            🏢 Căn hộ 2PN Sơn Trà (Mua bán)
          </button>
          <button
            className="prompt-btn prompt-btn-highlight"
            onClick={() => {
              setActiveTab("chat");
              setIsMobileSidebarOpen(false);
              handleSend("Tôi có 1 tỷ, muốn mua căn 3 tỷ ở Sơn Trà để cho thuê thì vay ngân hàng thế nào và pháp lý rủi ro gì?");
            }}
          >
            🏛️ Hội đồng A2A: Thẩm định căn 3 tỷ Sơn Trà
          </button>
        </div>
      </div>

      {/* Main Area: Chuyển đổi giữa Chat và Quản Trị Pháp Lý */}
      {activeTab === "chat" ? (
        <div className="chat-main">
          {/* Header với Navigation Switcher */}
          <div className="chat-header">
            <div className="header-left">
              <button
                className="btn-mobile-menu"
                onClick={() => setIsMobileSidebarOpen(true)}
                title="Mở menu & lịch sử hội thoại"
              >
                <Menu size={20} />
              </button>
              <div className="header-title-wrapper">
                <h3 className="header-title">
                  {activeThread?.title || "Trợ lý AI Nhà Đất & Pháp Lý Đà Nẵng"}
                </h3>
                <p className="header-session-id">
                  ID: <code>{activeThreadId ? activeThreadId.slice(0, 16) + (activeThreadId.length > 16 ? "..." : "") : ""}</code> | Khách: <code title={userId}>{userId.slice(0, 12)}...</code>
                </p>
              </div>
            </div>

            <div className="header-right">
              <button
                className="btn-mobile-new-thread"
                onClick={handleCreateNewThread}
                title="Tạo đoạn chat mới"
              >
                <Plus size={18} />
              </button>

              <div className="header-nav">
                <button
                  className={`nav-tab-btn ${activeTab === "chat" ? "active" : ""}`}
                  onClick={() => setActiveTab("chat")}
                >
                  <MessageSquare size={14} /> <span className="nav-btn-text">Tư Vấn BĐS</span>
                </button>
                <button
                  className={`nav-tab-btn ${activeTab === "due_diligence" ? "active" : ""}`}
                  onClick={() => setActiveTab("due_diligence")}
                >
                  <ShieldCheck size={14} /> <span className="nav-btn-text">Thẩm Định BĐS</span>
                </button>
                <button
                  className={`nav-tab-btn ${activeTab === "tenant" ? "active" : ""}`}
                  onClick={() => setActiveTab("tenant")}
                >
                  <LifeBuoy size={14} /> <span className="nav-btn-text">Tenant</span>
                </button>
                <button
                  className={`nav-tab-btn ${activeTab === "due_diligence_history" ? "active" : ""}`}
                  onClick={() => setActiveTab("due_diligence_history")}
                >
                  <History size={14} /> <span className="nav-btn-text">Lịch Sử Thẩm Định</span>
                </button>
                <button
                  className={`nav-tab-btn ${activeTab === "admin_legal" ? "active" : ""}`}
                  onClick={() => setActiveTab("admin_legal")}
                >
                  <Scale size={14} /> <span className="nav-btn-text">Quản Trị</span>
                </button>
              </div>

              {/* Widget Ví & Ngân Sách Cá Nhân User */}
              <div
                className="user-wallet-header-widget"
                onClick={() => setShowTopupModal(true)}
                title={`Hạng: ${userWallet?.group_name || "Tiêu chuẩn"} | Số dư: ${userWallet?.balance_vnd != null ? Math.round(userWallet.balance_vnd).toLocaleString("vi-VN") : 0}đ | Free hôm nay: ${userWallet?.daily_free_remaining_vnd != null ? Math.round(userWallet.daily_free_remaining_vnd).toLocaleString("vi-VN") : "5.000"}đ / ${userWallet?.daily_free_limit_vnd != null ? Math.round(userWallet.daily_free_limit_vnd).toLocaleString("vi-VN") : "5.000"}đ. Bấm để nạp thêm tiền!`}
              >
                <div className="wallet-widget-icon">
                  <Wallet size={14} />
                </div>
                <div className="wallet-widget-info">
                  <div className="wallet-widget-balance">
                    Ví: <b>{userWallet?.balance_vnd != null ? Math.round(userWallet.balance_vnd).toLocaleString("vi-VN") + "đ" : "0đ"}</b>
                    {userWallet?.group_name && (
                      <span className="wallet-header-tier-tag">{userWallet.group_name}</span>
                    )}
                  </div>
                  <div className="wallet-widget-free">
                    Free: <b>{userWallet?.daily_free_remaining_vnd != null ? Math.round(userWallet.daily_free_remaining_vnd).toLocaleString("vi-VN") + "đ" : "5.000đ"}</b>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-quick-topup"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowTopupModal(true);
                  }}
                  title="Nạp tiền vào tài khoản"
                >
                  + Nạp
                </button>
              </div>

              {/* Widget hiển thị ngân sách thread */}
              {threadBudget && (
                <div
                  className={`thread-budget-badge ${
                    threadBudget.is_exceeded
                      ? "danger"
                      : threadBudget.is_near_limit
                      ? "warning"
                      : "normal"
                  }`}
                  title={`Đã dùng: ${Math.round(threadBudget.spent_vnd).toLocaleString("vi-VN")}đ / ${Math.round(threadBudget.thread_limit_vnd).toLocaleString("vi-VN")}đ (${threadBudget.utilization_pct}%)`}
                >
                  <div className="budget-progress-track">
                    <div
                      className="budget-progress-bar"
                      style={{ width: `${Math.min(threadBudget.utilization_pct, 100)}%` }}
                    />
                  </div>
                  <span className="budget-text">
                    {threadBudget.is_exceeded
                      ? "⛔ Hết hạn mức"
                      : threadBudget.is_near_limit
                      ? `⚠️ Sắp hết: ${Math.round(threadBudget.remaining_vnd).toLocaleString("vi-VN")}đ`
                      : `Hạn mức: ${Math.round(threadBudget.remaining_vnd).toLocaleString("vi-VN")}/${Math.round(threadBudget.thread_limit_vnd).toLocaleString("vi-VN")}đ`}
                  </span>
                </div>
              )}

              <div className="status-badge">
                <div className="status-dot"></div> <span className="status-badge-text">Sẵn sàng</span>
              </div>
            </div>
          </div>

          {/* Danh sách tin nhắn */}
          <div className="message-list">
            {messages.map((msg, idx) => {
              const isLastBotMsg = msg.sender === "bot" && idx === messages.length - 1;
              const isStreaming = isLastBotMsg && loading;
              return (
                <div key={idx} className={`message-row ${msg.sender}`}>
                  <div className={`avatar ${msg.sender}`}>
                    {msg.sender === "bot" ? <Building2 size={18} /> : "Bạn"}
                  </div>
                  <div className="message-content">
                    {msg.sender === "bot" ? renderMessageContent(msg, isStreaming) : <div className="bubble" style={{ whiteSpace: "pre-wrap" }}>{msg.text}</div>}

                  {/* Property Carousel Cards - chỉ hiển thị sau khi chatbot phản hồi xong message (!isStreaming) */}
                  {!isStreaming && msg.properties && msg.properties.length > 0 && (
                    <div className="cards-scroll-container">
                      {msg.properties.map((item) => (
                        <div key={item.id} className="property-card">
                          <img src={item.image} alt={item.title} className="card-img" />
                          <div className="card-body">
                            <span className="card-badge">
                              <MapPin size={10} style={{ display: "inline", marginRight: "3px" }} />
                              {item.ward ? `${item.ward}, ` : ""}{item.district}
                            </span>
                            <h4 className="card-title">{item.title}</h4>
                            <div className="card-price">
                              {item.price ? `${item.price.toLocaleString("vi-VN")} VNĐ` : "Thỏa thuận"}
                              {item.category === "rent" ? "/tháng" : ""}
                            </div>
                            <div className="card-meta">
                              {item.bedrooms > 0 && (
                                <span style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                                  <Bed size={14} /> {item.bedrooms} PN
                                </span>
                              )}
                              <span style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                                <Maximize2 size={14} /> {item.area_m2} m²
                              </span>
                            </div>
                            <div className="card-actions">
                              <button className="btn-book" onClick={() => handleBookVisit(item)}>
                                Đặt lịch xem nhà
                              </button>
                              <button
                                type="button"
                                className="btn-due-diligence"
                                onClick={() => handleOpenDueDiligence(item)}
                                title="Thẩm định chuyên sâu pháp lý, quy hoạch, ngập lụt & tài chính AI"
                              >
                                <Sparkles size={13} /> Thẩm định chuyên sâu
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={messagesEndRef} />
          </div>

          {/* Input Bar */}
          <div className="chat-input-bar">
            {messages.length <= 2 && (
              <div className="mobile-quick-chips">
                <button
                  type="button"
                  className="quick-chip-btn quick-chip-highlight"
                  onClick={() => handleSend(SAMPLE_CONTRACT_PROMPT)}
                >
                  📋 Rà soát Hợp đồng cọc mẫu
                </button>
                <button
                  type="button"
                  className="quick-chip-btn"
                  onClick={() => handleSend("Người nước ngoài có được mua và sở hữu căn hộ chung cư tại Đà Nẵng không?")}
                >
                  ⚖️ Người nước ngoài mua chung cư
                </button>
                <button
                  type="button"
                  className="quick-chip-btn"
                  onClick={() => handleSend("Tính lãi vay ngân hàng mua nhà 2 tỷ, vay 70% trong 20 năm trả bao nhiêu?")}
                >
                  💰 Tính lãi vay 2 tỷ
                </button>
                <button
                  type="button"
                  className="quick-chip-btn"
                  onClick={() => handleSend("Tìm mua căn hộ 2 phòng ngủ Sơn Trà view biển dưới 3.5 tỷ")}
                >
                  🏢 Căn hộ 2PN Sơn Trà (Mua bán)
                </button>
                <button
                  type="button"
                  className="quick-chip-btn highlight"
                  onClick={() => handleSend("Tôi có 1 tỷ, muốn mua căn 3 tỷ ở Sơn Trà để cho thuê thì vay ngân hàng thế nào và pháp lý rủi ro gì?")}
                >
                  🏛️ Hội đồng A2A: Thẩm định căn 3 tỷ
                </button>
              </div>
            )}

            {/* Cảnh báo ngân sách thread đã vượt ngưỡng hoặc sắp hết */}
            {threadBudget && threadBudget.is_exceeded && (
              <div className="budget-alert-banner danger">
                <AlertCircle size={16} />
                <span>
                  Phiên hội thoại này đã đạt hạn mức ({Math.round(threadBudget.spent_vnd).toLocaleString("vi-VN")}đ / {Math.round(threadBudget.thread_limit_vnd).toLocaleString("vi-VN")}đ).
                  Vui lòng bấm <strong>"Tạo đoạn chat mới"</strong> để tiếp tục trò chuyện.
                </span>
              </div>
            )}
            {threadBudget && !threadBudget.is_exceeded && threadBudget.is_near_limit && (
              <div className="budget-alert-banner warning">
                <AlertCircle size={16} />
                <span>
                  Hạn mức phiên hội thoại sắp hết (còn lại {Math.round(threadBudget.remaining_vnd).toLocaleString("vi-VN")}đ).
                  Bạn có thể tạo đoạn chat mới bất cứ lúc nào.
                </span>
              </div>
            )}

            {/* Thẻ hiển thị file hợp đồng đính kèm */}
            {attachedContract && (
              <div className="attached-contract-chip">
                <div className="attached-contract-info">
                  <FileText size={15} className="attached-contract-icon" />
                  <span className="attached-contract-name">{attachedContract.name}</span>
                  <span className="attached-contract-size">({attachedContract.size})</span>
                </div>
                <button
                  type="button"
                  className="btn-remove-attachment"
                  onClick={() => setAttachedContract(null)}
                  title="Hủy đính kèm"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            <form
              className="input-container"
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
            >
              {/* Input file ẩn cho chức năng đính kèm hợp đồng */}
              <input
                type="file"
                ref={contractFileInputRef}
                style={{ display: "none" }}
                accept=".pdf,.docx,.doc,.txt,.md"
                onChange={handleContractFileUpload}
              />
              <button
                type="button"
                className={`btn-attach ${attachedContract ? "has-file" : ""}`}
                onClick={() => contractFileInputRef.current?.click()}
                disabled={loading || uploadingContract}
                title="Đính kèm file hợp đồng (.pdf, .docx, .txt, .md)"
              >
                {uploadingContract ? (
                  <div className="btn-spinner-small" />
                ) : (
                  <Paperclip size={18} />
                )}
              </button>

              <input
                type="text"
                placeholder={
                  threadBudget?.is_exceeded
                    ? "⛔ Phiên hội thoại đã hết hạn mức. Vui lòng tạo đoạn chat mới..."
                    : attachedContract
                    ? "Nhập thêm ghi chú hoặc nhấn gửi để thẩm định hợp đồng..."
                    : "Hỏi mua bán nhà đất, thẩm định dự án, tính lãi vay, BĐS Đà Nẵng..."
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={loading || threadBudget?.is_exceeded}
              />
              <button
                type="submit"
                className="btn-send"
                disabled={loading || uploadingContract || threadBudget?.is_exceeded}
              >
                <Send size={18} />
              </button>
            </form>
          </div>
        </div>
      ) : activeTab === "tenant" ? (
        <TenantSupportPanel onNavigate={setActiveTab} />
      ) : activeTab === "due_diligence" ? (
        /* ==================== MÀN HÌNH THẨM ĐỊNH BĐS CHUYÊN SÂU ==================== */
        <div className="admin-view-container" style={{ background: "#0b1329", minHeight: "100vh" }}>
          <div className="admin-header">
            <div className="admin-header-title-group">
              <button
                className="btn-mobile-menu"
                onClick={() => setIsMobileSidebarOpen(true)}
                title="Mở menu"
              >
                <Menu size={20} />
              </button>
              <div>
                <h2 className="admin-title">Thẩm Định Bất Động Sản Chuyên Sâu</h2>
                <p className="admin-subtitle">
                  Chọn BĐS từ danh sách hoặc dán liên kết tin đăng bất kỳ để chạy Multi-Agent Due Diligence
                </p>
              </div>
            </div>

            <div className="header-nav">
              <button className="nav-tab-btn" onClick={() => setActiveTab("chat")}>
                <MessageSquare size={14} /> <span className="nav-btn-text">Về Khung Chat</span>
              </button>
              <button className="nav-tab-btn active">
                <ShieldCheck size={14} /> <span className="nav-btn-text">Thẩm Định BĐS</span>
              </button>
              <button className="nav-tab-btn" onClick={() => setActiveTab("tenant")}>
                <LifeBuoy size={14} /> <span className="nav-btn-text">Tenant Support</span>
              </button>
              <button className="nav-tab-btn" onClick={() => setActiveTab("due_diligence_history")}>
                <History size={14} /> <span className="nav-btn-text">Lịch Sử Thẩm Định</span>
              </button>
              <button className="nav-tab-btn" onClick={() => setActiveTab("admin_legal")}>
                <Scale size={14} /> <span className="nav-btn-text">Quản Trị</span>
              </button>
            </div>
          </div>

          <ErrorBoundary title="Không thể tải màn hình Thẩm Định BĐS">
            <DueDiligenceWorkspace
              API_BASE={API_BASE}
              userId={userId}
              userWallet={userWallet}
              onOpenTopup={() => setShowTopupModal(true)}
              onRequireTopup={() => setShowTopupModal(true)}
              onWalletUpdate={(w) => setUserWallet(w)}
            />
          </ErrorBoundary>
        </div>
      ) : activeTab === "due_diligence_history" ? (
        /* ==================== MÀN HÌNH LỊCH SỬ THẨM ĐỊNH BĐS ==================== */
        <div className="admin-view-container" style={{ background: "#0b1329", minHeight: "100vh" }}>
          <div className="admin-header">
            <div className="admin-header-title-group">
              <button
                className="btn-mobile-menu"
                onClick={() => setIsMobileSidebarOpen(true)}
                title="Mở menu"
              >
                <Menu size={20} />
              </button>
              <div>
                <h2 className="admin-title">Lịch Sử & Báo Cáo Thẩm Định</h2>
                <p className="admin-subtitle">
                  Tra cứu lại các thẩm định cũ và cơ chế Smart Cache 48h tự động
                </p>
              </div>
            </div>

            <div className="header-nav">
              <button className="nav-tab-btn" onClick={() => setActiveTab("chat")}>
                <MessageSquare size={14} /> <span className="nav-btn-text">Về Khung Chat</span>
              </button>
              <button className="nav-tab-btn" onClick={() => setActiveTab("due_diligence")}>
                <ShieldCheck size={14} /> <span className="nav-btn-text">Thẩm Định BĐS</span>
              </button>
              <button className="nav-tab-btn" onClick={() => setActiveTab("tenant")}>
                <LifeBuoy size={14} /> <span className="nav-btn-text">Tenant Support</span>
              </button>
              <button className="nav-tab-btn active">
                <History size={14} /> <span className="nav-btn-text">Lịch Sử Thẩm Định</span>
              </button>
              <button className="nav-tab-btn" onClick={() => setActiveTab("admin_legal")}>
                <Scale size={14} /> <span className="nav-btn-text">Quản Trị</span>
              </button>
            </div>
          </div>

          <ErrorBoundary title="Không thể tải màn hình Lịch Sử Thẩm Định">
            <DueDiligenceHistory
              API_BASE={API_BASE}
              userId={userId}
              onOpenDossier={(dossier, prop, taskId, isCached) => {
                const effectiveProp = prop || {
                  id: taskId,
                  title: dossier?.property_title || "Bất động sản thẩm định",
                  district: dossier?.district || "Đà Nẵng",
                  price: dossier?.property_price || 0,
                  area: dossier?.area_m2 || 0
                };
                setSelectedDueDiligenceProperty(effectiveProp);
                setHistoryReviewData({ dossier, taskId, isCached });
                setIsDueDiligenceOpen(true);
              }}
              onOpenSettings={() => setShowDueDiligenceSettings(true)}
            />
          </ErrorBoundary>
        </div>
      ) : (
        /* ==================== MÀN HÌNH QUẢN TRỊ HỆ THỐNG ==================== */
        <div className="admin-view-container">
          <div className="admin-header">
            <div className="admin-header-title-group">
              <button
                className="btn-mobile-menu"
                onClick={() => setIsMobileSidebarOpen(true)}
                title="Mở menu"
              >
                <Menu size={20} />
              </button>
              <div>
                <h2 className="admin-title">
                  {adminSubTab === "legal"
                    ? "Quản Trị Cơ Sở Dữ Liệu Pháp Lý"
                    : "Quản Trị Chi Phí & Giám Sát AgentOps"}
                </h2>
                <p className="admin-subtitle">
                  {adminSubTab === "legal"
                    ? "Tải lên file PDF, Word (.docx), Markdown (.md) và nạp vector Qdrant."
                    : "Giám sát chi phí LLM, tokens, hiệu năng mô hình AI và kiểm soát ngân sách theo thời gian thực."}
                </p>
              </div>
            </div>

            <div className="header-nav">
              <button className="nav-tab-btn" onClick={() => setActiveTab("chat")}>
                <MessageSquare size={14} /> <span className="nav-btn-text">Về Khung Chat</span>
              </button>
              <button className="nav-tab-btn" onClick={() => setActiveTab("due_diligence")}>
                <ShieldCheck size={14} /> <span className="nav-btn-text">Thẩm Định BĐS</span>
              </button>
              <button className="nav-tab-btn" onClick={() => setActiveTab("tenant")}>
                <LifeBuoy size={14} /> <span className="nav-btn-text">Tenant Support</span>
              </button>
              <button className="nav-tab-btn" onClick={() => setActiveTab("due_diligence_history")}>
                <History size={14} /> <span className="nav-btn-text">Lịch Sử Thẩm Định</span>
              </button>
              <button className="nav-tab-btn active">
                <Scale size={14} /> <span className="nav-btn-text">Quản Trị</span>
              </button>
            </div>
          </div>

          {/* Thanh Chuyển Tab Phân Hệ Quản Trị */}
          <div className="admin-subnav-bar">
            <button
              className={`admin-subnav-btn ${adminSubTab === "legal" ? "active" : ""}`}
              onClick={() => setAdminSubTab("legal")}
            >
              <Scale size={15} />
              <span>Cơ Sở Dữ Liệu Pháp Lý</span>
            </button>
            <button
              className={`admin-subnav-btn ${adminSubTab === "agentops" ? "active" : ""}`}
              onClick={() => setAdminSubTab("agentops")}
            >
              <Activity size={15} />
              <span>Quản Trị Chi Phí & AgentOps</span>
            </button>
          </div>

          {adminSubTab === "agentops" ? (
            <AgentOpsAdmin API_BASE={API_BASE} />
          ) : (
            <>
              {/* Thông báo Admin */}
              {adminMessage && (
                <div
                  style={{
                    padding: "12px 16px",
                    borderRadius: "10px",
                    marginBottom: "20px",
                    fontSize: "13px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    background:
                      adminMessage.type === "success" ? "#ecfdf5" : adminMessage.type === "error" ? "#fef2f2" : "#eff6ff",
                    color:
                      adminMessage.type === "success" ? "#065f46" : adminMessage.type === "error" ? "#991b1b" : "#1e40af",
                    border: `1px solid ${
                      adminMessage.type === "success" ? "#a7f3d0" : adminMessage.type === "error" ? "#fecaca" : "#bfdbfe"
                    }`
                  }}
                >
                  <span>{adminMessage.text}</span>
                  <button
                    onClick={() => setAdminMessage(null)}
                    style={{ border: "none", background: "transparent", cursor: "pointer", color: "inherit" }}
                  >
                    <X size={16} />
                  </button>
                </div>
              )}

              {/* Stats Grid */}
              <div className="admin-stats-grid">
                <div className="admin-stat-card">
                  <div style={{ background: "#dbeafe", color: "#2563eb", padding: "10px", borderRadius: "10px" }}>
                    <FileText size={22} />
                  </div>
                  <div>
                    <div style={{ fontSize: "12px", color: "#64748b" }}>Tổng số tài liệu</div>
                    <div style={{ fontSize: "20px", fontWeight: "700", color: "#0f172a" }}>{legalDocs.length}</div>
                  </div>
                </div>

                <div className="admin-stat-card">
                  <div style={{ background: "#dcfce7", color: "#16a34a", padding: "10px", borderRadius: "10px" }}>
                    <Database size={22} />
                  </div>
                  <div>
                    <div style={{ fontSize: "12px", color: "#64748b" }}>Tổng số đoạn (Chunks)</div>
                    <div style={{ fontSize: "20px", fontWeight: "700", color: "#0f172a" }}>
                      {legalDocs.reduce((acc, d) => acc + (d.chunks_count || 0), 0)}
                    </div>
                  </div>
                </div>

                <div className="admin-stat-card">
                  <div style={{ background: "#fef3c7", color: "#d97706", padding: "10px", borderRadius: "10px" }}>
                    <Scale size={22} />
                  </div>
                  <div>
                    <div style={{ fontSize: "12px", color: "#64748b" }}>Vector Collection</div>
                    <div style={{ fontSize: "14px", fontWeight: "700", color: "#0f172a" }}>danang_legal_docs</div>
                  </div>
                </div>
              </div>

              {/* Vùng Upload Dropzone */}
              <div className="admin-upload-zone" onClick={() => fileInputRef.current?.click()}>
                <input
                  type="file"
                  ref={fileInputRef}
                  style={{ display: "none" }}
                  accept=".pdf,.docx,.md,.markdown,.txt"
                  onChange={handleFileUpload}
                />
                <UploadCloud size={40} color="#2563eb" style={{ margin: "0 auto 10px" }} />
                <h4 style={{ fontSize: "15px", fontWeight: "700", color: "#0f172a", marginBottom: "6px" }}>
                  {uploading ? "Đang xử lý tài liệu..." : "Tải lên văn bản pháp lý mới"}
                </h4>
                <p style={{ fontSize: "13px", color: "#64748b" }}>
                  Hỗ trợ định dạng <b>.pdf</b>, <b>.docx</b> (Word) và <b>.md</b> (Markdown). Hệ thống tự động chuyển đổi sang Markdown chuẩn.
                </p>
              </div>

              {/* Bảng danh sách tài liệu */}
              <div className="legal-table-container">
                <div style={{ padding: "16px 20px", borderBottom: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <h4 style={{ fontSize: "14px", fontWeight: "700", color: "#0f172a" }}>
                    Danh Sách Văn Bản Quy Phạm Pháp Luật
                  </h4>
                  <button
                    onClick={fetchLegalDocs}
                    style={{
                      background: "#f1f5f9",
                      border: "none",
                      padding: "6px 12px",
                      borderRadius: "6px",
                      fontSize: "12px",
                      cursor: "pointer",
                      fontWeight: "600"
                    }}
                  >
                    Làm mới
                  </button>
                </div>

                <table className="legal-table">
                  <thead>
                    <tr>
                      <th>Tên văn bản</th>
                      <th>Tập tin gốc</th>
                      <th>Kích thước</th>
                      <th>Ngày nạp</th>
                      <th>Trạng thái</th>
                      <th>Số Chunks</th>
                      <th style={{ textAlign: "right" }}>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {legalDocs.length === 0 ? (
                      <tr>
                        <td colSpan={7} style={{ textAlign: "center", padding: "30px", color: "#94a3b8" }}>
                          Chưa có tài liệu pháp lý nào. Hãy tải lên tài liệu đầu tiên!
                        </td>
                      </tr>
                    ) : (
                      legalDocs.map((doc) => (
                        <tr key={doc.id}>
                          <td style={{ fontWeight: "600", color: "#0f172a" }}>{doc.title || doc.filename}</td>
                          <td>
                            <span style={{ background: "#f1f5f9", padding: "2px 6px", borderRadius: "4px", fontSize: "11px" }}>
                              {doc.filename}
                            </span>
                          </td>
                          <td>{(doc.size / 1024).toFixed(1)} KB</td>
                          <td>{doc.uploaded_at}</td>
                          <td>
                            {doc.status === "indexed" ? (
                              <span className="badge-status badge-indexed">
                                <Check size={12} style={{ marginRight: "3px" }} /> Đã Index
                              </span>
                            ) : (
                              <span className="badge-status badge-pending">
                                <AlertCircle size={12} style={{ marginRight: "3px" }} /> Chờ Index
                              </span>
                            )}
                          </td>
                          <td><b>{doc.chunks_count || 0}</b></td>
                          <td style={{ textAlign: "right" }}>
                            <button
                              className="btn-action"
                              style={{ background: "#e0f2fe", color: "#0369a1" }}
                              onClick={() => handlePreviewDoc(doc.id, doc.title || doc.filename)}
                              title="Xem trước Markdown"
                            >
                              <Eye size={12} /> Xem
                            </button>
                            <button
                              className="btn-action"
                              style={{ background: "#dcfce7", color: "#15803d" }}
                              onClick={() => handleIndexDoc(doc.id)}
                              title="Cắt đoạn và nạp Vector vào Qdrant"
                            >
                              <Database size={12} /> Nạp Vector
                            </button>
                            <button
                              className="btn-action"
                              style={{ background: "#fee2e2", color: "#b91c1c" }}
                              onClick={() => handleDeleteDoc(doc.id, doc.title || doc.filename)}
                              title="Xóa tài liệu"
                            >
                              <Trash2 size={12} />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ==================== RIGHT-SIDE DRAWER CĂN CỨ PHÁP LÝ ==================== */}
      {activeDrawerCitations && activeDrawerCitations.length > 0 && (
        <div className="citations-drawer-overlay" onClick={() => setActiveDrawerCitations(null)}>
          <div className="citations-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div style={{ background: "#dbeafe", color: "#2563eb", padding: "8px", borderRadius: "8px" }}>
                  <Scale size={20} />
                </div>
                <div>
                  <h3 style={{ fontSize: "15px", fontWeight: "700", color: "#0f172a" }}>Căn Cứ Pháp Lý Đối Chiếu</h3>
                  <p style={{ fontSize: "12px", color: "#64748b" }}>Trích xuất từ Qdrant Vector DB</p>
                </div>
              </div>
              <button
                onClick={() => setActiveDrawerCitations(null)}
                style={{ border: "none", background: "transparent", cursor: "pointer", color: "#64748b" }}
              >
                <X size={20} />
              </button>
            </div>

            <div className="drawer-body">
              {/* Pills chuyển đổi trích dẫn [1], [2],... */}
              <div className="citation-tabs">
                {activeDrawerCitations.map((item, i) => {
                  const idx = item.index || i + 1;
                  const isSelected = selectedCitationIndex === idx ||
                    (!activeDrawerCitations.some((c) => (c.index || 0) === selectedCitationIndex) && i === 0);
                  return (
                    <button
                      key={idx}
                      className={`citation-tab-pill ${isSelected ? "active" : ""}`}
                      onClick={() => setSelectedCitationIndex(idx)}
                    >
                      Trích dẫn [{idx}]
                    </button>
                  );
                })}
              </div>

              {/* Chi tiết trích dẫn đang chọn */}
              {(() => {
                const current =
                  activeDrawerCitations.find((c) => c.index === selectedCitationIndex) ||
                  activeDrawerCitations[0];
                if (!current) return null;

                return (
                  <div className="citation-detail-card">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "12px" }}>
                      <div>
                        <span style={{ fontSize: "11px", fontWeight: "700", color: "#2563eb", textTransform: "uppercase" }}>
                          Văn Bản Quy Phạm
                        </span>
                        <h4 style={{ fontSize: "15px", fontWeight: "700", color: "#0f172a", marginTop: "2px" }}>
                          {current.doc_title || "Văn bản Luật"}
                        </h4>
                      </div>
                      {current.score && (
                        <span
                          style={{
                            background: "#dcfce7",
                            color: "#15803d",
                            fontSize: "11px",
                            fontWeight: "700",
                            padding: "2px 8px",
                            borderRadius: "6px"
                          }}
                        >
                          Độ khớp: {Math.round(current.score * 100)}%
                        </span>
                      )}
                    </div>

                    {current.chapter && (
                      <div style={{ fontSize: "12px", color: "#475569", fontWeight: "600", marginBottom: "6px" }}>
                        {current.chapter}
                      </div>
                    )}

                    {current.article && (
                      <div style={{ fontSize: "13px", color: "#1e40af", fontWeight: "700", marginBottom: "12px" }}>
                        {current.article}
                      </div>
                    )}

                    <div
                      style={{
                        background: "#ffffff",
                        padding: "14px",
                        borderRadius: "8px",
                        border: "1px solid #e2e8f0",
                        fontSize: "13px",
                        lineHeight: "1.6",
                        color: "#334155",
                        whiteSpace: "pre-wrap"
                      }}
                    >
                      {current.content}
                    </div>

                    <div style={{ marginTop: "16px", fontSize: "12px", color: "#64748b" }}>
                      💡 <i>Căn cứ được dùng làm cơ sở suy luận cho câu trả lời của trợ lý AI.</i>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL PREVIEW MARKDOWN ==================== */}
      {previewDoc && (
        <div className="modal-overlay" onClick={() => setPreviewDoc(null)}>
          <div
            className="modal-card"
            style={{ width: "700px", maxWidth: "90vw", maxHeight: "85vh", display: "flex", flexDirection: "column" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h3 style={{ fontSize: "16px", fontWeight: "700" }}>Xem trước: {previewDoc.title}</h3>
                <span style={{ fontSize: "12px", color: "#64748b" }}>Định dạng Markdown đã chuẩn hóa</span>
              </div>
              <button
                onClick={() => setPreviewDoc(null)}
                style={{ border: "none", background: "transparent", cursor: "pointer" }}
              >
                <X size={20} color="#64748b" />
              </button>
            </div>

            <div
              style={{
                flex: 1,
                overflowY: "auto",
                background: "#f8fafc",
                padding: "16px",
                borderRadius: "8px",
                border: "1px solid #e2e8f0",
                fontSize: "13px",
                lineHeight: "1.6",
                whiteSpace: "pre-wrap",
                fontFamily: "monospace"
              }}
            >
              {previewDoc.content}
            </div>

            <div style={{ marginTop: "16px", display: "flex", justifyContent: "flex-end" }}>
              <button
                className="btn-book"
                style={{ padding: "8px 16px" }}
                onClick={() => setPreviewDoc(null)}
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Lead Capture */}
      {selectedProperty && (
        <div className="modal-overlay" onClick={() => setSelectedProperty(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ fontSize: "16px", fontWeight: "700" }}>Đặt lịch hẹn xem BĐS</h3>
              <button
                onClick={() => setSelectedProperty(null)}
                style={{ border: "none", background: "transparent", cursor: "pointer" }}
              >
                <X size={20} color="#64748b" />
              </button>
            </div>

            {leadSuccess ? (
              <div style={{ textAlign: "center", padding: "30px 0" }}>
                <CheckCircle2 size={48} color="#10b981" style={{ margin: "0 auto 12px" }} />
                <h4 style={{ color: "#0f172a", marginBottom: "6px" }}>Đặt lịch thành công!</h4>
                <p style={{ fontSize: "13px", color: "#64748b" }}>
                  Môi giới khu vực Đà Nẵng sẽ liên hệ lại với anh/chị trong ít phút.
                </p>
              </div>
            ) : (
              <form onSubmit={submitLead}>
                <div style={{ fontSize: "13px", color: "#2563eb", marginBottom: "16px", fontWeight: "600" }}>
                  BĐS: {selectedProperty.title}
                </div>
                <div className="form-group">
                  <label>Họ và tên của anh/chị</label>
                  <input
                    type="text"
                    required
                    placeholder="Nguyễn Văn A"
                    value={leadForm.name}
                    onChange={(e) => setLeadForm({ ...leadForm, name: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>Số điện thoại / Zalo</label>
                  <input
                    type="tel"
                    required
                    placeholder="0905 xxx xxx"
                    value={leadForm.phone}
                    onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>Ghi chú thời gian muốn xem</label>
                  <input
                    type="text"
                    placeholder="Ví dụ: Thứ 7 tuần này lúc 9h sáng..."
                    value={leadForm.note}
                    onChange={(e) => setLeadForm({ ...leadForm, note: e.target.value })}
                  />
                </div>
                <button type="submit" className="btn-book" style={{ marginTop: "10px", padding: "10px" }}>
                  Xác nhận gửi thông tin
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal Nạp Tiền (Mock Topup) */}
      <TopupModal
        isOpen={showTopupModal}
        onClose={() => setShowTopupModal(false)}
        userId={userId}
        wallet={userWallet}
        onTopupSuccess={(updatedWallet) => {
          setUserWallet(updatedWallet);
        }}
        API_BASE={API_BASE}
      />

      {/* Modal Thẩm Định Chuyên Sâu Bất Động Sản (Milestone 4) */}
      {isDueDiligenceOpen && selectedDueDiligenceProperty && (
        <DueDiligenceModal
          key={selectedDueDiligenceProperty.id || "empty"}
          isOpen={isDueDiligenceOpen}
          onClose={handleCloseDueDiligence}
          property={selectedDueDiligenceProperty}
          userId={userId}
          userWallet={userWallet}
          API_BASE={API_BASE}
          initialDossier={historyReviewData?.dossier}
          initialTaskId={historyReviewData?.taskId}
          initialIsCached={historyReviewData?.isCached}
          onOpenTopup={() => {
            handleCloseDueDiligence();
            setShowTopupModal(true);
          }}
          onRequireTopup={() => {
            handleCloseDueDiligence();
            setShowTopupModal(true);
          }}
          onWalletUpdate={(updatedWallet) => setUserWallet(updatedWallet)}
        />
      )}

      {/* Modal Cài Đặt Thẩm Định & Cache */}
      <DueDiligenceSettingsModal
        isOpen={showDueDiligenceSettings}
        onClose={() => setShowDueDiligenceSettings(false)}
        API_BASE={API_BASE}
      />
    </div>
  );
}
