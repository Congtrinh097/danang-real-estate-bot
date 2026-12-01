import React, { useState, useEffect, useMemo } from "react";
import {
  Search,
  Link2,
  Building2,
  MapPin,
  Maximize2,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Scale,
  ArrowRight,
  ExternalLink,
  RotateCcw,
} from "lucide-react";
import DueDiligenceModal from "./DueDiligenceModal";
import "./DueDiligenceWorkspace.css";

const formatShortVND = (val) => {
  const num = Number(val) || 0;
  if (num <= 0) return "Chưa rõ giá";
  if (num >= 1_000_000_000) {
    return `${(num / 1_000_000_000).toFixed(2).replace(/\.?0+$/, "")} Tỷ`;
  }
  if (num >= 1_000_000) {
    return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, "")} Triệu`;
  }
  return `${num.toLocaleString("vi-VN")} đ`;
};

const EMPTY_FORM = {
  id: "",
  title: "",
  price: "",
  area_m2: "",
  district: "",
  ward: "",
  property_type: "other",
  legal_status: "",
  developer_name: "",
  description: "",
  source_url: "",
  image: "",
};

export default function DueDiligenceWorkspace({
  API_BASE = "",
  userId,
  userWallet,
  onOpenTopup,
  onRequireTopup,
  onWalletUpdate,
}) {
  const [inputMode, setInputMode] = useState("list"); // "list" | "url"
  const [properties, setProperties] = useState([]);
  const [loadingProps, setLoadingProps] = useState(false);
  const [propsError, setPropsError] = useState(null);

  // List filters
  const [searchQuery, setSearchQuery] = useState("");
  const [districtFilter, setDistrictFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");

  // URL Extraction state
  const [listingUrl, setListingUrl] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState(null);
  const [extractWarnings, setExtractWarnings] = useState([]);
  const [extractionMethod, setExtractionMethod] = useState("");

  // Editable property form + active running property
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [hasSelection, setHasSelection] = useState(false);
  const [formError, setFormError] = useState(null);
  const [activeProperty, setActiveProperty] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const fetchProperties = async () => {
      setLoadingProps(true);
      setPropsError(null);
      try {
        const res = await fetch(`${API_BASE}/api/properties`);
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.detail || "Không thể tải danh sách bất động sản.");
        }
        if (!cancelled) {
          setProperties(data.properties || []);
        }
      } catch (err) {
        if (!cancelled) {
          setPropsError(err.message || "Lỗi kết nối khi tải danh sách BĐS.");
        }
      } finally {
        if (!cancelled) {
          setLoadingProps(false);
        }
      }
    };
    fetchProperties();
    return () => {
      cancelled = true;
    };
  }, [API_BASE]);

  const districts = useMemo(() => {
    const set = new Set(properties.map((p) => p.district).filter(Boolean));
    return Array.from(set);
  }, [properties]);

  const filteredProperties = useMemo(() => {
    const kw = searchQuery.trim().toLowerCase();
    return properties.filter((p) => {
      if (districtFilter !== "all" && p.district !== districtFilter) return false;
      if (categoryFilter !== "all" && p.category !== categoryFilter) return false;
      if (!kw) return true;
      return (
        (p.title || "").toLowerCase().includes(kw) ||
        (p.district || "").toLowerCase().includes(kw) ||
        (p.ward || "").toLowerCase().includes(kw) ||
        (p.description || "").toLowerCase().includes(kw)
      );
    });
  }, [properties, searchQuery, districtFilter, categoryFilter]);

  const handleSelectFromList = (prop) => {
    setFormError(null);
    setExtractWarnings([]);
    setExtractionMethod("");
    setFormData({
      id: prop.id || `list_${Date.now()}`,
      title: prop.title || "",
      price: prop.price ? String(prop.price) : "",
      area_m2: prop.area_m2 ? String(prop.area_m2) : "",
      district: prop.district || "",
      ward: prop.ward || "",
      property_type: prop.property_type || "other",
      legal_status: prop.legal_status || "",
      developer_name: prop.developer_name || "",
      description: prop.description || "",
      source_url: "",
      image: prop.image || "",
    });
    setHasSelection(true);
    setActiveProperty(null);
  };

  const handleExtractUrl = async (e) => {
    e.preventDefault();
    const url = listingUrl.trim();
    if (!url) {
      setExtractError("Vui lòng dán đường dẫn (URL) tin đăng bất động sản.");
      return;
    }

    setExtracting(true);
    setExtractError(null);
    setExtractWarnings([]);
    setFormError(null);

    try {
      const res = await fetch(`${API_BASE}/api/due-diligence/extract-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.detail || "Không thể trích xuất dữ liệu từ liên kết này.");
      }

      const p = data.property || {};
      setFormData({
        id: `url_${Date.now()}`,
        title: p.title || "",
        price: p.price > 0 ? String(p.price) : "",
        area_m2: p.area_m2 > 0 ? String(p.area_m2) : "",
        district: p.district || "",
        ward: p.ward || "",
        property_type: p.property_type || "other",
        legal_status: p.legal_status || "",
        developer_name: p.developer_name || "",
        description: p.description || "",
        source_url: p.source_url || url,
        image: p.image || "",
      });
      setExtractWarnings(data.warnings || p.warnings || []);
      setExtractionMethod(p.extraction_method || "");
      setHasSelection(true);
      setActiveProperty(null);
    } catch (err) {
      setExtractError(err.message || "Đã xảy ra lỗi khi trích xuất liên kết.");
    } finally {
      setExtracting(false);
    }
  };

  const handleFieldChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleLaunchDueDiligence = (e) => {
    e.preventDefault();
    setFormError(null);

    const priceNum = Number(formData.price);
    const areaNum = Number(formData.area_m2);

    if (!formData.title.trim()) {
      setFormError("Vui lòng nhập tên / tiêu đề bất động sản.");
      return;
    }
    if (!priceNum || priceNum <= 0) {
      setFormError("Vui lòng nhập mức giá hợp lệ (lớn hơn 0 VNĐ).");
      return;
    }
    if (!areaNum || areaNum <= 0) {
      setFormError("Vui lòng nhập diện tích hợp lệ (lớn hơn 0 m²).");
      return;
    }
    if (!formData.district.trim()) {
      setFormError("Vui lòng nhập Quận / Huyện.");
      return;
    }

    setActiveProperty({
      id: formData.id || `dd_${Date.now()}`,
      title: formData.title.trim(),
      price: priceNum,
      area_m2: areaNum,
      district: formData.district.trim(),
      ward: formData.ward.trim(),
      property_type: formData.property_type,
      legal_status: formData.legal_status.trim(),
      developer_name: formData.developer_name.trim(),
      description: formData.description.trim(),
      source_url: formData.source_url.trim(),
      image: formData.image,
    });
  };

  if (activeProperty) {
    return (
      <div className="dd-workspace">
        <DueDiligenceModal
          key={activeProperty.id}
          isOpen={true}
          embedded={true}
          onClose={() => setActiveProperty(null)}
          property={activeProperty}
          userId={userId}
          userWallet={userWallet}
          API_BASE={API_BASE}
          onOpenTopup={onOpenTopup}
          onRequireTopup={onRequireTopup}
          onWalletUpdate={onWalletUpdate}
        />
      </div>
    );
  }

  return (
    <div className="dd-workspace">
      <div className="dd-ws-grid">
        {/* Left Column: Source Selector */}
        <div className="dd-ws-panel">
          <div className="dd-ws-mode-tabs">
            <button
              type="button"
              className={`dd-ws-mode-tab ${inputMode === "list" ? "active" : ""}`}
              onClick={() => setInputMode("list")}
            >
              <Building2 size={16} />
              <span>Chọn từ danh sách BĐS</span>
            </button>
            <button
              type="button"
              className={`dd-ws-mode-tab ${inputMode === "url" ? "active" : ""}`}
              onClick={() => setInputMode("url")}
            >
              <Link2 size={16} />
              <span>Dán link BĐS bất kỳ</span>
            </button>
          </div>

          {inputMode === "list" ? (
            <div className="dd-ws-list-section">
              <div className="dd-ws-filters">
                <div className="dd-ws-search-box">
                  <Search size={15} />
                  <input
                    type="text"
                    placeholder="Tìm theo tên, đường, phường..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
                <select
                  value={districtFilter}
                  onChange={(e) => setDistrictFilter(e.target.value)}
                  className="dd-ws-select"
                >
                  <option value="all">Tất cả quận</option>
                  {districts.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="dd-ws-select"
                >
                  <option value="all">Tất cả loại</option>
                  <option value="sale">Mua bán</option>
                  <option value="rent">Cho thuê</option>
                </select>
              </div>

              {loadingProps ? (
                <div className="dd-ws-empty">
                  <Loader2 size={22} className="dd-spin" />
                  <span>Đang tải danh sách bất động sản...</span>
                </div>
              ) : propsError ? (
                <div className="dd-ws-alert error">{propsError}</div>
              ) : filteredProperties.length === 0 ? (
                <div className="dd-ws-empty">Không tìm thấy bất động sản phù hợp.</div>
              ) : (
                <div className="dd-ws-cards">
                  {filteredProperties.map((prop) => {
                    const isSelected = formData.id === prop.id;
                    return (
                      <div
                        key={prop.id}
                        className={`dd-ws-card ${isSelected ? "selected" : ""}`}
                        onClick={() => handleSelectFromList(prop)}
                      >
                        {prop.image && (
                          <img src={prop.image} alt={prop.title} className="dd-ws-card-img" />
                        )}
                        <div className="dd-ws-card-body">
                          <div className="dd-ws-card-top">
                            <span className="dd-ws-badge">
                              {prop.category === "rent" ? "Cho thuê" : "Mua bán"}
                            </span>
                            <span className="dd-ws-price">{formatShortVND(prop.price)}</span>
                          </div>
                          <h4 className="dd-ws-card-title">{prop.title}</h4>
                          <div className="dd-ws-card-meta">
                            <span>
                              <MapPin size={12} /> {prop.ward ? `${prop.ward}, ` : ""}
                              {prop.district}
                            </span>
                            <span>
                              <Maximize2 size={12} /> {prop.area_m2} m²
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="dd-ws-url-section">
              <div className="dd-ws-url-intro">
                <h4>Trích xuất thông tin tự động từ liên kết BĐS</h4>
                <p>
                  Dán đường dẫn tin đăng từ các trang như{" "}
                  <code>batdongsan.com.vn</code>, <code>chotot.com</code>,{" "}
                  <code>alonhadat.com.vn</code>, <code>mogi.vn</code>... Hệ thống sẽ tự động đọc dữ
                  liệu làm đầu vào cho quy trình thẩm định chuyên sâu.
                </p>
              </div>

              <form onSubmit={handleExtractUrl} className="dd-ws-url-form">
                <input
                  type="url"
                  className="dd-ws-url-input"
                  placeholder="https://batdongsan.com.vn/ban-nha-rieng-..."
                  value={listingUrl}
                  onChange={(e) => setListingUrl(e.target.value)}
                  required
                />
                <button type="submit" className="dd-ws-extract-btn" disabled={extracting}>
                  {extracting ? (
                    <>
                      <Loader2 size={16} className="dd-spin" />
                      <span>Đang trích xuất...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles size={16} />
                      <span>Trích xuất dữ liệu</span>
                    </>
                  )}
                </button>
              </form>

              {extractError && <div className="dd-ws-alert error">{extractError}</div>}

              {extractWarnings.length > 0 && (
                <div className="dd-ws-alert warning">
                  <AlertTriangle size={16} />
                  <div>
                    <strong>Lưu ý khi trích xuất:</strong>
                    <ul>
                      {extractWarnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {extractionMethod && !extractError && (
                <div className="dd-ws-alert success">
                  <CheckCircle2 size={16} />
                  <span>
                    Đã trích xuất xong (nguồn: <code>{extractionMethod}</code>). Vui lòng kiểm tra
                    và bổ sung thông tin ở khung bên phải trước khi chạy thẩm định.
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Review & Launch Form */}
        <div className="dd-ws-panel dd-ws-form-panel">
          <div className="dd-ws-form-header">
            <div>
              <h3>
                <Scale size={18} /> Thông tin BĐS đầu vào
              </h3>
              <p>
                {hasSelection
                  ? "Kiểm tra hoặc tinh chỉnh lại các thông số trước khi kích hoạt Multi-Agent thẩm định."
                  : "Chọn 1 BĐS từ danh sách hoặc trích xuất từ link, hoặc nhập trực tiếp bên dưới."}
              </p>
            </div>
            {hasSelection && (
              <button
                type="button"
                className="dd-ws-reset-btn"
                onClick={() => {
                  setFormData(EMPTY_FORM);
                  setHasSelection(false);
                  setExtractWarnings([]);
                  setExtractionMethod("");
                  setFormError(null);
                }}
              >
                <RotateCcw size={14} /> Làm mới
              </button>
            )}
          </div>

          {formData.source_url && (
            <div className="dd-ws-source-pill">
              <Link2 size={13} />
              <span>Nguồn liên kết:</span>
              <a href={formData.source_url} target="_blank" rel="noreferrer">
                {formData.source_url} <ExternalLink size={12} />
              </a>
            </div>
          )}

          {formError && <div className="dd-ws-alert error">{formError}</div>}

          <form onSubmit={handleLaunchDueDiligence} className="dd-ws-form">
            <div className="dd-ws-field">
              <label>Tên / Tiêu đề bất động sản *</label>
              <input
                type="text"
                placeholder="VD: Nhà phố 3 tầng đường Nguyễn Văn Linh, Hải Châu"
                value={formData.title}
                onChange={(e) => handleFieldChange("title", e.target.value)}
                required
              />
            </div>

            <div className="dd-ws-row-2">
              <div className="dd-ws-field">
                <label>
                  Giá chào bán / thuê (VNĐ) *{" "}
                  {Number(formData.price) > 0 && (
                    <span className="dd-ws-hint">({formatShortVND(formData.price)})</span>
                  )}
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  placeholder="VD: 3500000000"
                  value={formData.price}
                  onChange={(e) => handleFieldChange("price", e.target.value)}
                  required
                />
              </div>

              <div className="dd-ws-field">
                <label>Diện tích (m²) *</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  placeholder="VD: 100"
                  value={formData.area_m2}
                  onChange={(e) => handleFieldChange("area_m2", e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="dd-ws-row-2">
              <div className="dd-ws-field">
                <label>Quận / Huyện *</label>
                <input
                  type="text"
                  placeholder="VD: Hải Châu, Sơn Trà, Ngũ Hành Sơn..."
                  value={formData.district}
                  onChange={(e) => handleFieldChange("district", e.target.value)}
                  required
                />
              </div>

              <div className="dd-ws-field">
                <label>Phường / Xã</label>
                <input
                  type="text"
                  placeholder="VD: Hòa Xuân, An Hải Tây..."
                  value={formData.ward}
                  onChange={(e) => handleFieldChange("ward", e.target.value)}
                />
              </div>
            </div>

            <div className="dd-ws-row-2">
              <div className="dd-ws-field">
                <label>Pháp lý</label>
                <input
                  type="text"
                  placeholder="VD: Sổ hồng chính chủ, Sổ đỏ..."
                  value={formData.legal_status}
                  onChange={(e) => handleFieldChange("legal_status", e.target.value)}
                />
              </div>

              <div className="dd-ws-field">
                <label>Chủ đầu tư / Dự án (nếu có)</label>
                <input
                  type="text"
                  placeholder="VD: Sun Group, FPT City..."
                  value={formData.developer_name}
                  onChange={(e) => handleFieldChange("developer_name", e.target.value)}
                />
              </div>
            </div>

            <div className="dd-ws-field">
              <label>Mô tả / Ghi chú thêm</label>
              <textarea
                rows={3}
                placeholder="Thông tin mô tả chi tiết về vị trí, đường trước nhà, tiện ích..."
                value={formData.description}
                onChange={(e) => handleFieldChange("description", e.target.value)}
              />
            </div>

            <button type="submit" className="dd-ws-launch-btn">
              <span>Tiếp tục vào Quy trình Thẩm định Chuyên sâu</span>
              <ArrowRight size={17} />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
