import { useState } from "react";
import type { PrepDraft } from "./utils/gaReport";

const FIELDS = [
  ["evidence", "What was observed"],
  ["impact", "Impact"],
  ["nextSteps", "Next steps (after > = benefit)"],
] as const;

type Props = {
  drafts: PrepDraft[];
  onChange: (d: PrepDraft[]) => void;
  onSave: (changed: PrepDraft[]) => void;
  onClose: () => void;
  onRegenerate: (d: PrepDraft) => Promise<void>;
};

export function PrepPanel({ drafts, onChange, onSave, onClose, onRegenerate }: Props) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState("");
  // sửa nội dung: bỏ xác nhận, đánh dấu đã sửa
  const patch = (i: number, p: Partial<PrepDraft>) =>
    onChange(drafts.map((d, n) => (n === i ? { ...d, ...p, confirmed: p.confirmed ?? false, dirty: d.dirty || p.confirmed === undefined } : d)));
  // thay đổi phụ (góp ý, bỏ gợi ý): không đụng trạng thái xác nhận
  const plain = (i: number, p: Partial<PrepDraft>) =>
    onChange(drafts.map((d, n) => (n === i ? { ...d, ...p } : d)));
  const toSave = drafts.filter(d => d.confirmed && (!d.saved || d.dirty));

  return (
    <div className="scratchpad-backdrop theme-modal" style={{ zIndex: 1100 }}>
      <div className="scratchpad-modal"
        style={{ width: "min(900px, 95vw)", maxWidth: "95vw", maxHeight: "90vh", display: "flex", flexDirection: "column", borderRadius: 4 }}>
        <div className="scratchpad-header">
          <div>
            <div className="scratchpad-title">Prepare notes for teachers</div>
            <div className="scratchpad-sub">
              Saved items are collapsed. New or changed notes are drafted by AI: check, edit, confirm. Your original notes are never changed.
            </div>
          </div>
        </div>
        <div style={{ overflowY: "auto", padding: 16, display: "grid", gap: 12 }}>
          {drafts.map((d, i) => {
            const collapsed = d.saved && !d.dirty && !open[d.id];
            return (
              <div key={d.id} style={{ border: "1px solid var(--c-line)", borderRadius: 4, padding: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <div>
                    <strong>{d.indicator}</strong>
                    {d.context && <span style={{ fontSize: 12, color: "var(--c-text-muted)" }}> · {d.context}</span>}{" "}
                    <span style={{ fontSize: 11, color: d.saved && !d.dirty ? "var(--c-success)" : "var(--c-brand)" }}>
                      {d.saved ? (d.dirty ? "Edited (not saved)" : "✓ Saved") : "New"}
                    </span>
                  </div>
                  {d.saved && !d.dirty && (
                    <button type="button" className="btn" onClick={() => setOpen({ ...open, [d.id]: !open[d.id] })}>
                      {open[d.id] ? "Hide" : "Edit / Regenerate"}
                    </button>
                  )}
                </div>
                {collapsed ? (
                  <div style={{ fontSize: 13, color: "var(--c-text)", marginTop: 6, whiteSpace: "pre-wrap" }}>{d.teacherText}</div>
                ) : (
                  <>
                    {FIELDS.map(([key, label]) => (
                      <div key={key} style={{ marginTop: 6 }}>
                        <div style={{ fontSize: 11, color: "var(--c-text-muted)" }}>{label}</div>
                        <textarea rows={2} style={{ width: "100%", fontSize: 13, borderRadius: 4 }}
                          value={d[key]}
                          onChange={e => patch(i, { [key]: e.target.value } as Partial<PrepDraft>)} />
                        {d.original[key] !== d[key] && (
                          <div style={{ fontSize: 11, color: "var(--c-text-muted)" }}>Original: {d.original[key]}</div>
                        )}
                      </div>
                    ))}
                    <div style={{ marginTop: 8 }}>
                      <div style={{ fontSize: 11, color: "var(--c-brand)", fontWeight: 600 }}>Message to the teacher</div>
                      <textarea rows={3}
                        style={{ width: "100%", fontSize: 13, borderRadius: 4, border: "1px solid var(--c-brand)" }}
                        value={d.teacherText}
                        onChange={e => patch(i, { teacherText: e.target.value })} />
                    </div>
                    {d.toneRevised && (
                      <div style={{ marginTop: 6, padding: 8, borderRadius: 4, background: "var(--c-surface-soft)", fontSize: 12 }}>
                        <div style={{ fontWeight: 600, color: "var(--c-brand)" }}>Softer version available</div>
                        <div style={{ whiteSpace: "pre-wrap", margin: "4px 0" }}>{d.toneRevised}</div>
                        <button type="button" className="btn" style={{ marginRight: 6 }}
                          onClick={() => patch(i, { teacherText: d.toneRevised!, toneRevised: undefined })}>
                          Use this version
                        </button>
                        <button type="button" className="btn" onClick={() => plain(i, { toneRevised: undefined })}>
                          Dismiss
                        </button>
                      </div>
                    )}
                    {[...d.questions, ...d.warnings].map(w => (
                      <div key={w} style={{ color: "var(--c-on-warning)", fontSize: 12, marginTop: 4 }}>{w}</div>
                    ))}
                    <input placeholder="Feedback for the AI (optional)" value={d.feedback ?? ""}
                      style={{ width: "100%", marginTop: 8, borderRadius: 4 }}
                      onChange={e => plain(i, { feedback: e.target.value })} />
                    <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                      <button type="button" className="btn" disabled={!!busy}
                        onClick={async () => { setBusy(d.id); await onRegenerate(d); setBusy(""); }}>
                        {busy === d.id ? "Writing..." : "Regenerate"}
                      </button>
                      <button type="button" className="btn" disabled={!d.teacherText.trim()}
                        onClick={() => patch(i, { confirmed: !d.confirmed })}>
                        {d.confirmed ? "✓ Confirmed" : "Confirm"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
        <div style={{ padding: 16, borderTop: "1px solid var(--c-line)", display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>Close</button>
          <button type="button" className="btn" style={{ background: "var(--c-brand)", color: "white", border: "none" }}
            disabled={toSave.length === 0} onClick={() => onSave(toSave)}>
            Save {toSave.length} change{toSave.length === 1 ? "" : "s"}
          </button>
        </div>
      </div>
    </div>
  );
}
