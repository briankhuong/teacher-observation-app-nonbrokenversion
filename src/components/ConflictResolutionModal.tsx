import React, { useState, useEffect, useRef } from "react";
import ReactDOM from "react-dom";
import {
  FIELD_KEYS, FIELD_LABELS, buildChoices, buildResolved, fieldDiffers, indicatorDiff, valueOf,
} from "../db/resolveConflict";
import type { FieldKey, IndicatorChoice, Source } from "../db/resolveConflict";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onResolve: (mergedData: any) => void;
  localData: any;
  serverData: any;
  defaultSource?: Source;
}

const SOURCES: Source[] = ["local", "server"];
const SOURCE_LABEL: Record<Source, string> = { local: "On iPad", server: "On Server" };

const styles: Record<string, React.CSSProperties> = {
  overlay: {
    position: "fixed", inset: 0, backgroundColor: "rgba(0,0,0,0.9)", zIndex: 99999,
    display: "flex", alignItems: "center", justifyContent: "center",
    fontFamily: "Inter, -apple-system, sans-serif",
  },
  modal: {
    backgroundColor: "#0a0a0c", width: "96%", maxWidth: 1100, height: "92vh", borderRadius: 16,
    border: "1px solid #27272a", display: "flex", flexDirection: "column", overflow: "hidden", color: "#f4f4f5",
  },
  header: {
    padding: "16px 28px", borderBottom: "1px solid #18181b", display: "flex",
    justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap",
  },
  body: { flex: 1, overflowY: "auto", padding: 24, WebkitOverflowScrolling: "touch" },
  card: {
    marginBottom: 24, borderRadius: 12, backgroundColor: "#111113", border: "1px solid #27272a",
    padding: "16px 20px",
  },
  changedCard: { backgroundColor: "rgba(168, 85, 247, 0.06)", border: "1px solid rgba(168, 85, 247, 0.3)" },
  title: { fontSize: 15, fontWeight: 600, color: "#a1a1aa", marginBottom: 12 },
  grid: { display: "flex", gap: 16 },
  choice: {
    flex: 1, padding: 12, borderRadius: 8, cursor: "pointer", border: "1px solid #27272a",
    backgroundColor: "#18181b", fontSize: 14, whiteSpace: "pre-wrap", color: "#a1a1aa",
  },
  selected: { borderColor: "#6366f1", backgroundColor: "rgba(99, 102, 241, 0.08)", color: "#fff" },
  label: { fontSize: 12, color: "#71717a", fontWeight: 600, marginBottom: 6 },
  textarea: {
    width: "100%", minHeight: 60, padding: 12, borderRadius: 6, fontSize: 14, marginTop: 12,
    border: "1px dashed #3f3f46", backgroundColor: "#0a0a0c", color: "#e4e4e7", resize: "vertical",
  },
  btn: {
    backgroundColor: "#18181b", color: "#d4d4d8", border: "1px solid #27272a", padding: "8px 14px",
    borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer",
  },
  primary: {
    backgroundColor: "#059669", color: "white", padding: "10px 20px", borderRadius: 8,
    fontWeight: 600, fontSize: 14, border: "none", cursor: "pointer",
  },
  footer: {
    padding: "16px 28px", borderTop: "1px solid #18181b", display: "flex",
    justifyContent: "space-between", gap: 12,
  },
};

function getDiff(oldText = "", newText = "") {
  const a = oldText.split(/(\s+)/);
  const b = newText.split(/(\s+)/);
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  const out: { type: "equal" | "add" | "remove"; value: string }[] = [];
  let i = a.length, j = b.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) { out.unshift({ type: "equal", value: a[--i] }); j--; }
    else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) out.unshift({ type: "add", value: b[--j] });
    else out.unshift({ type: "remove", value: a[--i] });
  }
  return out;
}

const flags = (i: any) =>
  [
    i?.good && "Strength",
    i?.growth && "Growth",
    i?.favorite && "Favorite",
    i?.includeInTrainerSummary && "A",
    i?.includeInTeacherPrep && "T",
  ].filter(Boolean).join(", ");

const allFields = (source: Source) =>
  Object.fromEntries(FIELD_KEYS.map((k) => [k, source])) as Record<FieldKey, Source>;

export const ConflictResolutionModal: React.FC<Props> = ({
  isOpen, onClose, onResolve, localData, serverData, defaultSource,
}) => {
  const [fields, setFields] = useState<Record<FieldKey, Source>>(allFields("server"));
  const [choices, setChoices] = useState<IndicatorChoice[]>([]);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const cursor = useRef(-1);

  useEffect(() => {
    if (!isOpen || !localData || !serverData) return;
    const source = defaultSource || "server";
    setFields(allFields(source));
    setChoices(buildChoices(localData, serverData, source));
    cursor.current = -1;
  }, [isOpen, localData, serverData, defaultSource]);

  if (!isOpen || !localData || !serverData) return null;

  const takeAll = (source: Source) => {
    setFields(allFields(source));
    setChoices((prev) => prev.map((c) => ({ ...c, source, edited: undefined, reviewed: true })));
  };
  const update = (id: string, patch: Partial<IndicatorChoice>) =>
    setChoices((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch, reviewed: true } : c)));

  const changedFields = FIELD_KEYS.filter((k) => fieldDiffers(localData, serverData, k));
  const rows = choices.map((c) => ({ c, diff: indicatorDiff(c) }));
  const conflicts = rows.filter((r) => r.diff.length && !r.c.reviewed);

  const step = (dir: 1 | -1) => {
    if (!conflicts.length) return;
    cursor.current = (cursor.current + dir + conflicts.length) % conflicts.length;
    cardRefs.current[conflicts[cursor.current].c.id]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return ReactDOM.createPortal(
    <div style={styles.overlay}>
      <div style={styles.modal}>
        <div style={styles.header}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Review conflicts</h2>
          <div style={{ display: "flex", gap: 8 }}>
            {SOURCES.map((s) => (
              <button key={s} style={styles.btn} onClick={() => takeAll(s)}>Take all {SOURCE_LABEL[s]}</button>
            ))}
            <button style={styles.btn} onClick={onClose}>Close</button>
          </div>
        </div>

        <div style={styles.body}>
          {changedFields.length > 0 && (
            <div style={{ ...styles.card, ...styles.changedCard }}>
              <div style={styles.title}>General information</div>
              {changedFields.map((k) => (
                <div key={k} style={{ marginBottom: 12 }}>
                  <div style={styles.label}>{FIELD_LABELS[k]}</div>
                  <div style={styles.grid}>
                    {SOURCES.map((s) => (
                      <div key={s} onClick={() => setFields((f) => ({ ...f, [k]: s }))}
                        style={{ ...styles.choice, ...(fields[k] === s ? styles.selected : {}) }}>
                        <div style={styles.label}>{fields[k] === s ? "✓ " : ""}{SOURCE_LABEL[s]}</div>
                        {valueOf(s === "local" ? localData : serverData, k) || <i>Empty</i>}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {rows.map(({ c, diff }) => {
            const info = c.local || c.server;
            const base = c[c.source];
            const textChanged = (c.local?.commentText || "") !== (c.server?.commentText || "");
            const others = diff.filter((k) => !["commentText", "good", "growth", "existence"].includes(k));
            return (
              <div key={c.id} ref={(el) => { cardRefs.current[c.id] = el; }}
                style={{ ...styles.card, ...(diff.length ? styles.changedCard : {}) }}>
                <div style={styles.title}>{info.number} {info.title}</div>
                {textChanged && (
                  <div style={{ marginBottom: 12, fontSize: 13, whiteSpace: "pre-wrap", color: "#e2e8f0" }}>
                    <div style={styles.label}>Changes from iPad to Server</div>
                    {getDiff(c.local?.commentText || "", c.server?.commentText || "").map((p, n) => (
                      <span key={n} style={
                        p.type === "add" ? { color: "#4ade80", background: "rgba(34,197,94,0.2)" }
                          : p.type === "remove" ? { color: "#f87171", textDecoration: "line-through" }
                            : undefined
                      }>{p.value}</span>
                    ))}
                  </div>
                )}
                {others.length > 0 && <div style={styles.label}>Also different: {others.join(", ")}</div>}
                <div style={styles.grid}>
                  {SOURCES.map((s) => (
                    <div key={s} onClick={() => update(c.id, { source: s, edited: undefined })}
                      style={{ ...styles.choice, ...(c.source === s ? styles.selected : {}) }}>
                      <div style={styles.label}>
                        {c.source === s ? "✓ " : ""}{SOURCE_LABEL[s]} {flags(c[s]) && `(${flags(c[s])})`}
                      </div>
                      {!c[s] ? <i>Not in this version</i> : c[s].commentText || <i>No comment</i>}
                    </div>
                  ))}
                </div>
                {base && (
                  <textarea style={styles.textarea} aria-label="Resulting comment"
                    value={c.edited ?? base.commentText ?? ""}
                    onChange={(e) => update(c.id, { edited: e.target.value })} />
                )}
              </div>
            );
          })}
        </div>

        <div style={styles.footer}>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button style={styles.btn} onClick={() => step(-1)}>Previous conflict</button>
            <button style={styles.btn} onClick={() => step(1)}>Next conflict</button>
            <span style={styles.label}>{conflicts.length} not reviewed</span>
          </div>
          <button style={styles.primary}
            onClick={() => onResolve(buildResolved(localData, serverData, fields, choices))}>
            Update & Sync
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
