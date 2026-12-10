import type { PrepDraft } from "./utils/gaReport";

const FIELDS = [
  ["evidence", "What was observed"],
  ["impact", "Impact"],
  ["nextSteps", "Next steps (after > = benefit)"],
] as const;

type Props = {
  drafts: PrepDraft[];
  onChange: (d: PrepDraft[]) => void;
  onSave: (confirmed: PrepDraft[]) => void;
  onClose: () => void;
};

export function PrepPanel({ drafts, onChange, onSave, onClose }: Props) {
  const patch = (i: number, p: Partial<PrepDraft>) =>
    onChange(drafts.map((d, n) => (n === i ? { ...d, ...p, confirmed: p.confirmed ?? false } : d)));
  const confirmed = drafts.filter(d => d.confirmed);

  return (
    <div className="scratchpad-backdrop" style={{ zIndex: 1100 }}>
      <div className="scratchpad-modal"
        style={{ width: "min(900px, 95vw)", maxWidth: "95vw", maxHeight: "90vh", display: "flex", flexDirection: "column", borderRadius: 4 }}>
        <div className="scratchpad-header">
          <div>
            <div className="scratchpad-title">Prepare notes for teachers</div>
            <div className="scratchpad-sub">
              Check that the AI understood each note, edit if needed, then confirm. Your original notes are not changed.
            </div>
          </div>
        </div>
        <div style={{ overflowY: "auto", padding: 16, display: "grid", gap: 12 }}>
          {drafts.map((d, i) => (
            <div key={d.id} style={{ border: "1px solid #334155", borderRadius: 4, padding: 10 }}>
              <strong>{d.indicator}</strong>
              {d.context && <span style={{ fontSize: 12, color: "#94a3b8" }}> · {d.context}</span>}
              {FIELDS.map(([key, label]) => (
                <div key={key} style={{ marginTop: 6 }}>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>{label}</div>
                  <textarea rows={2} style={{ width: "100%", fontSize: 13, borderRadius: 4 }}
                    value={d[key]}
                    onChange={e => patch(i, { [key]: e.target.value } as Partial<PrepDraft>)} />
                  {d.original[key] !== d[key] && (
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>Original: {d.original[key]}</div>
                  )}
                </div>
              ))}
              <div style={{ marginTop: 8 }}>
                <div style={{ fontSize: 11, color: "#38bdf8", fontWeight: 600 }}>Message to the teacher</div>
                <textarea rows={3}
                  style={{ width: "100%", fontSize: 13, borderRadius: 4, border: "1px solid rgba(56,189,248,0.6)" }}
                  value={d.teacherText}
                  onChange={e => patch(i, { teacherText: e.target.value })} />
              </div>
              {d.toneRevised && (
                <div style={{ marginTop: 6, padding: 8, borderRadius: 4, background: "rgba(56,189,248,0.1)", fontSize: 12 }}>
                  <div style={{ fontWeight: 600, color: "#38bdf8" }}>Softer version available</div>
                  <div style={{ whiteSpace: "pre-wrap", margin: "4px 0" }}>{d.toneRevised}</div>
                  <button type="button" className="btn" style={{ marginRight: 6 }}
                    onClick={() => patch(i, { teacherText: d.toneRevised!, toneRevised: undefined })}>
                    Use this version
                  </button>
                  <button type="button" className="btn" onClick={() => patch(i, { toneRevised: undefined })}>
                    Dismiss
                  </button>
                </div>
              )}
              {[...d.questions, ...d.warnings].map(w => (
                <div key={w} style={{ color: "#facc15", fontSize: 12, marginTop: 4 }}>{w}</div>
              ))}
              <button type="button" className="btn" style={{ marginTop: 8 }}
                disabled={!d.teacherText.trim()}
                onClick={() => patch(i, { confirmed: !d.confirmed })}>
                {d.confirmed ? "✓ Confirmed" : "Confirm"}
              </button>
            </div>
          ))}
        </div>
        <div style={{ padding: 16, borderTop: "1px solid rgba(51,65,85,0.5)", display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn" style={{ background: "#38bdf8", color: "white", border: "none" }}
            disabled={confirmed.length === 0} onClick={() => onSave(confirmed)}>
            Save {confirmed.length} confirmed
          </button>
        </div>
      </div>
    </div>
  );
}
