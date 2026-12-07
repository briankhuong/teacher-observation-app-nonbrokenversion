import type { GaCard } from "./utils/gaReport";
import { useState } from "react";
type Props = { cards: GaCard[]; onChange: (c: GaCard[]) => void; onApply: (text: string) => void; onRegenerate: (card: GaCard) => Promise<void> };
export function GaReview({ cards, onChange, onApply, onRegenerate }: Props) {
    const [busy, setBusy] = useState("");   // đặt TRƯỚC dòng if (!cards.length)
    if (!cards.length) return null;
    const patch = (i: number, p: Partial<GaCard>) =>
        onChange(cards.map((c, n) => (n === i ? { ...c, ...p } : c)));
    const left = cards.filter(c => !c.approved).length;
    return (
        <div style={{ display: "grid", gap: 12, marginBottom: 16 }}>
            {cards.map((c, i) => (
                <div key={c.id} style={{ display: "flex", flexWrap: "wrap", gap: 12, paddingBottom: 12, borderBottom: "1px solid #334155" }}>
                    <div style={{ flex: "1 1 260px", fontSize: 13 }}>
                        <strong>{c.indicator}</strong>
                        <div>Thấy: {c.evidence}</div>
                        <div>Ảnh hưởng: {c.impact}</div>
                        <div>Đề xuất: {c.nextSteps}</div>
                    </div>
                    <div style={{ flex: "2 1 320px" }}>
                        <textarea value={c.text} rows={4} style={{ width: "100%" }}
                            onChange={e => patch(i, { text: e.target.value, approved: false })} />
                        {c.warnings.map(w => <div key={w} style={{ color: "#facc15", fontSize: 12 }}>{w}</div>)}
                        <button type="button" className="btn" disabled={!c.text.trim()}
                            onClick={() => patch(i, { approved: !c.approved })}>
                            {c.approved ? "✓ Đã đạt" : "Đạt"}
                        </button>
                        <input placeholder="Góp ý (không bắt buộc)" value={c.feedback ?? ""}
                            onChange={e => patch(i, { feedback: e.target.value })} />
                        <button type="button" className="btn" disabled={!!busy}
                            onClick={async () => { setBusy(c.id); await onRegenerate(c); setBusy(""); }}>
                            {busy === c.id ? "Đang viết..." : "Viết lại"}
                        </button>
                    </div>
                </div>
            ))}
            <button type="button" className="btn" disabled={left > 0}
                onClick={() => onApply(cards.map(c => `- ${c.text.trim()}`).join("\n\n"))}>
                {left ? `Còn ${left} đoạn chưa duyệt` : "Đưa vào báo cáo"}
            </button>
        </div>
    );
}