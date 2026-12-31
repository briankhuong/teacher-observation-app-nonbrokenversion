import type { ClarifiedItem } from "./utils/gaReport";
const FIELDS = [
    ["evidence", "Thấy gì"],
    ["impact", "Ảnh hưởng"],
    ["nextSteps", "Đề xuất"],
] as const;
type Props = {
    items: ClarifiedItem[];
    busy: boolean;
    onChange: (items: ClarifiedItem[]) => void;
    onConfirm: (items: ClarifiedItem[]) => void;
    onSkip: () => void;
};
export function GaClarify({ items, busy, onChange, onConfirm, onSkip }: Props) {
    if (!items.length) return null;
    const patch = (i: number, p: Partial<ClarifiedItem>) =>
        onChange(items.map((c, n) => (n === i ? { ...c, ...p, confirmed: p.confirmed ?? false } : c)));
    const left = items.filter(c => !c.confirmed).length;
    return (
        <div style={{ display: "grid", gap: 12, marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>
                Kiểm tra AI đã hiểu đúng ý chưa trước khi viết báo cáo
            </div>
            {items.map((c, i) => (
                <div key={c.id} style={{ border: "1px solid var(--c-line)", borderRadius: 8, padding: 10 }}>
                    <strong>{c.indicator}</strong>
                    {FIELDS.map(([key, label]) => (
                        <div key={key} style={{ marginTop: 6 }}>
                            <div style={{ fontSize: 11, color: "var(--c-text-muted)" }}>{label}</div>
                            <textarea
                                rows={2}
                                style={{ width: "100%", fontSize: 13 }}
                                value={c[key]}
                                onChange={e => patch(i, { [key]: e.target.value } as Partial<ClarifiedItem>)}
                            />
                            {c.original[key] !== c[key] && (
                                <div style={{ fontSize: 11, color: "var(--c-text-muted)" }}>Gốc: {c.original[key]}</div>
                            )}
                        </div>
                    ))}
                    {[...c.questions, ...c.warnings].map(w => (
                        <div key={w} style={{ color: "var(--c-on-warning)", fontSize: 12, marginTop: 4 }}>{w}</div>
                    ))}
                    <button type="button" className="btn" style={{ marginTop: 6 }}
                        onClick={() => patch(i, { confirmed: !c.confirmed })}>
                        {c.confirmed ? "✓ Đúng ý" : "Đúng ý"}
                    </button>
                </div>
            ))}
            <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn" disabled={left > 0 || busy} onClick={() => onConfirm(items)}>
                    {busy ? "Đang viết..." : left ? `Còn ${left} mục chưa xác nhận` : "Gửi cho AI viết"}
                </button>
                <button type="button" className="btn" disabled={busy} onClick={onSkip}>
                    Bỏ qua, dùng ghi chú gốc
                </button>
            </div>
        </div>
    );
}