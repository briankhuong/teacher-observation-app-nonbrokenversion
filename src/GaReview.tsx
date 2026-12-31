import { useState } from "react";
import type { GaCard } from "./utils/gaReport";

export type DoneRow = { indicator: string; source: string; text: string; live: boolean };

type Props = {
  cards: GaCard[];
  done: DoneRow[];
  onChange: (c: GaCard[]) => void;
  onAdd: (c: GaCard) => void;
  onAddAll: () => void;
  onUndo: (d: DoneRow) => void;
  onRegenerate: (c: GaCard) => Promise<void>;
};

export function GaReview({ cards, done, onChange, onAdd, onAddAll, onUndo, onRegenerate }: Props) {
  const [busy, setBusy] = useState("");
  const [showDone, setShowDone] = useState(false);
  if (!cards.length && !done.length) return null;
  const patch = (i: number, p: Partial<GaCard>) =>
    onChange(cards.map((c, n) => (n === i ? { ...c, ...p } : c)));
  const addable = cards.filter(c => c.text.trim()).length;

  return (
    <div style={{ display: "grid", gap: 12, marginBottom: 16 }}>
      {done.length > 0 && (
        <div>
          <button type="button" className="btn" onClick={() => setShowDone(v => !v)}>
            ✓ In report ({done.length}) {showDone ? "▾" : "▸"}
          </button>
          {showDone && done.map(d => (
            <div key={d.indicator + d.source}
              style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12, padding: "6px 0", borderBottom: "1px solid var(--c-line)" }}>
              <div style={{ flex: 1 }}>
                <strong>{d.indicator}</strong> {d.text}
                {!d.live && (
                  <div style={{ color: "var(--c-on-warning)" }}>
                    ⚠ Ghi chú đã đổi sau khi thêm. Đoạn cũ có thể còn trong báo cáo.
                  </div>
                )}
              </div>
              <button type="button" className="btn" onClick={() => onUndo(d)}>Undo</button>
            </div>
          ))}
        </div>
      )}
      {cards.map((c, i) => (
        <div key={c.id} style={{ display: "flex", flexWrap: "wrap", gap: 12, paddingBottom: 12, borderBottom: "1px solid var(--c-line)" }}>
          <div style={{ flex: "1 1 260px", fontSize: 13 }}>
            <strong>{c.indicator}</strong>
            <div>Thấy: {c.evidence}</div>
            <div>Ảnh hưởng: {c.impact}</div>
            <div>Đề xuất: {c.nextSteps}</div>
          </div>
          <div style={{ flex: "2 1 320px" }}>
            <textarea value={c.text} rows={4} style={{ width: "100%", borderRadius: 4 }}
              onChange={e => patch(i, { text: e.target.value })} />
            {c.warnings.map(w => <div key={w} style={{ color: "var(--c-on-warning)", fontSize: 12 }}>{w}</div>)}
            <input placeholder="Góp ý cho AI (không bắt buộc)" value={c.feedback ?? ""}
              style={{ width: "100%", marginTop: 4, borderRadius: 4 }}
              onChange={e => patch(i, { feedback: e.target.value })} />
            <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
              <button type="button" className="btn" disabled={!!busy}
                onClick={async () => { setBusy(c.id); await onRegenerate(c); setBusy(""); }}>
                {busy === c.id ? "Đang viết..." : "Viết lại"}
              </button>
              <button type="button" className="btn" style={{ background: "var(--c-brand)", color: "white", border: "none" }}
                disabled={!c.text.trim()} onClick={() => onAdd(c)}>
                Add to report
              </button>
            </div>
          </div>
        </div>
      ))}
      {cards.length > 1 && (
        <button type="button" className="btn" disabled={!addable} onClick={onAddAll}>
          Add all {addable} to report
        </button>
      )}
    </div>
  );
}
