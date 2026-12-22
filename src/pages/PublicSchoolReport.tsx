import React, { useEffect, useMemo, useState } from "react";
const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:4000";
const TYPE_VI: Record<string, string> = {
    Visit: "Dự giờ",
    LVA: "Phân tích video lớp học",
    Training: "Tập huấn",
};
interface PublicReportEntry {
    id: string;
    campus: string;
    teacherName: string;
    supportType: string;
    date: string; // YYYY-MM-DD
    summaryVn: string;
}
function monthKey(dateStr: string): string {
    const m = /^(\d{4})-(\d{2})/.exec(dateStr || "");
    return m ? `${m[1]}-${m[2]}` : "unknown";
}
function monthLabel(key: string): string {
    const m = /^(\d{4})-(\d{2})$/.exec(key);
    return m ? `Tháng ${m[2]}/${m[1]}` : "Khác";
}
function formatDate(dateStr: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr || "");
    return m ? `${m[3]}/${m[2]}/${m[1]}` : dateStr;
}
export const PublicSchoolReport: React.FC<{ token: string }> = ({ token }) => {
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [schoolName, setSchoolName] = useState("");
    const [entries, setEntries] = useState<PublicReportEntry[]>([]);
    const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});
    const [teacherFilter, setTeacherFilter] = useState("all");
    useEffect(() => {
        let cancelled = false;
        (async () => {
            setLoading(true);
            setError("");
            try {
                const res = await fetch(`${API_BASE}/api/public-report/${encodeURIComponent(token)}`);
                const json = await res.json();
                if (!res.ok) throw new Error(json.error || "Không tìm thấy báo cáo");
                if (cancelled) return;
                setSchoolName(json.schoolName || "");
                const list: PublicReportEntry[] = json.entries || [];
                setEntries(list);
                // Tự động mở tháng mới nhất, gập các tháng cũ
                const firstMonth = list[0]?.date ? monthKey(list[0].date) : "";
                if (firstMonth) setExpandedMonths({ [firstMonth]: true });
            } catch (e: any) {
                if (!cancelled) setError(e.message || "Có lỗi xảy ra khi tải báo cáo.");
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [token]);
    const teacherOptions = useMemo(
        () => Array.from(new Set(entries.map((e) => e.teacherName).filter(Boolean))).sort(),
        [entries]
    );
    const groupedByMonth = useMemo(() => {
        const filtered =
            teacherFilter === "all" ? entries : entries.filter((e) => e.teacherName === teacherFilter);
        const map = new Map<string, PublicReportEntry[]>();
        filtered.forEach((e) => {
            const k = monthKey(e.date);
            if (!map.has(k)) map.set(k, []);
            map.get(k)!.push(e);
        });
        return Array.from(map.entries())
            .sort((a, b) => b[0].localeCompare(a[0])) // mới nhất lên đầu
            .map(([key, items]) => ({ key, label: monthLabel(key), items }));
    }, [entries, teacherFilter]);
    const toggleMonth = (key: string) => {
        setExpandedMonths((prev) => ({ ...prev, [key]: !prev[key] }));
    };
    if (loading) {
        return (
            <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#f3f4f6", fontFamily: "'Segoe UI', sans-serif" }}>
                <p style={{ color: "#4b5563" }}>Đang tải báo cáo hỗ trợ…</p>
            </div>
        );
    }
    if (error) {
        return (
            <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#f3f4f6", padding: 20, fontFamily: "'Segoe UI', sans-serif" }}>
                <div style={{ background: "#fff", padding: 24, borderRadius: 10, maxWidth: 420, textAlign: "center", border: "1px solid #e5e7eb" }}>
                    <h2 style={{ margin: "0 0 8px", color: "#dc2626", fontSize: 18 }}>Không mở được báo cáo</h2>
                    <p style={{ margin: 0, color: "#6b7280", fontSize: 14 }}>{error}</p>
                </div>
            </div>
        );
    }
    return (
        <div style={{ minHeight: "100vh", background: "#f3f4f6", padding: "24px 12px 48px", fontFamily: "'Segoe UI', Helvetica, Arial, sans-serif", color: "#1f2937" }}>
            <div style={{ maxWidth: 820, margin: "0 auto" }}>
                {/* Header */}
                <div style={{ background: "#4f46e5", color: "#fff", borderRadius: 12, padding: "24px 20px", marginBottom: 16 }}>
                    <div style={{ fontSize: 12, letterSpacing: "0.06em", textTransform: "uppercase", color: "#c7d2fe" }}>
                        GrapeSEED Vietnam • Lịch sử hỗ trợ giáo viên
                    </div>
                    <h1 style={{ margin: "6px 0 4px", fontSize: 22 }}>{schoolName}</h1>
                    <div style={{ fontSize: 13, color: "#e0e7ff" }}>
                        {entries.length} buổi hỗ trợ • {groupedByMonth.length} đợt báo cáo
                    </div>
                </div>
                {/* Bộ lọc giáo viên */}
                {teacherOptions.length > 1 && (
                    <div style={{ background: "#fff", borderRadius: 10, padding: "12px 16px", marginBottom: 16, border: "1px solid #e5e7eb", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                        <label style={{ fontSize: 13, fontWeight: 600, color: "#374151" }}>Lọc theo giáo viên:</label>
                        <select
                            value={teacherFilter}
                            onChange={(e) => setTeacherFilter(e.target.value)}
                            style={{ padding: "6px 10px", borderRadius: 6, border: "1px solid #d1d5db", fontSize: 13 }}
                        >
                            <option value="all">Tất cả hỗ trợ ({entries.length})</option>
                            {teacherOptions.map((t) => (
                                <option key={t} value={t}>
                                    {t}
                                </option>
                            ))}
                        </select>
                    </div>
                )}
                {/* Danh sách Accordion theo tháng */}
                {groupedByMonth.length === 0 ? (
                    <div style={{ background: "#fff", padding: 32, borderRadius: 10, textAlign: "center", color: "#6b7280" }}>
                        Chưa có nhận xét nào được chia sẻ.
                    </div>
                ) : (
                    groupedByMonth.map((group, idx) => {
                        const isOpen = !!expandedMonths[group.key];
                        return (
                            <div key={group.key} style={{ background: "#fff", borderRadius: 10, border: "1px solid #e5e7eb", marginBottom: 12, overflow: "hidden" }}>
                                <button
                                    type="button"
                                    onClick={() => toggleMonth(group.key)}
                                    style={{
                                        width: "100%",
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        padding: "14px 18px",
                                        background: isOpen ? "#eef2ff" : "#fff",
                                        border: "none",
                                        borderBottom: isOpen ? "1px solid #e0e7ff" : "none",
                                        cursor: "pointer",
                                        textAlign: "left",
                                    }}
                                >
                                    <div>
                                        <span style={{ fontSize: 16, fontWeight: 700, color: "#1e1b4b" }}>
                                            {group.label}
                                        </span>
                                        {idx === 0 && (
                                            <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, background: "#4f46e5", color: "#fff", padding: "2px 8px", borderRadius: 999 }}>
                                                Mới nhất
                                            </span>
                                        )}
                                        <div style={{ fontSize: 12, color: "#6b7280", marginTop: 2 }}>
                                            {group.items.length} nhận xét giáo viên
                                        </div>
                                    </div>
                                    <span style={{ fontSize: 18, color: "#4f46e5" }}>{isOpen ? "▾" : "▸"}</span>
                                </button>
                                {isOpen && (
                                    <div style={{ padding: "8px 18px 16px" }}>
                                        {group.items.map((item, i) => (
                                            <div
                                                key={item.id}
                                                style={{
                                                    padding: "14px 0",
                                                    borderBottom: i === group.items.length - 1 ? "none" : "1px solid #f3f4f6",
                                                }}
                                            >
                                                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
                                                    <div style={{ fontWeight: 700, color: "#111827", fontSize: 15 }}>
                                                        {item.teacherName}
                                                        {item.campus && (
                                                            <span style={{ fontWeight: 400, color: "#6b7280", fontSize: 13 }}>
                                                                {" "}• {item.campus}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div style={{ fontSize: 12, color: "#6b7280" }}>
                                                        {TYPE_VI[item.supportType] || item.supportType} • {formatDate(item.date)}
                                                    </div>
                                                </div>
                                                <div style={{ whiteSpace: "pre-wrap", fontSize: 14, lineHeight: 1.65, color: "#374151" }}>
                                                    {item.summaryVn}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })
                )}
                <div style={{ textAlign: "center", fontSize: 12, color: "#9ca3af", marginTop: 24 }}>
                    Thông tin nội bộ - GrapeSEED Vietnam Training Team
                </div>
            </div>
        </div>
    );
};
