import { useState } from "react";
import { buildOpening } from "./utils/adminOpening";

const KEY = "admin-opening-strengths";
const DEFAULTS = [
  "dạy các học liệu chính xác",
  "thực hiện đầy đủ và hiệu quả các hoạt động trong giáo án mẫu",
  "duy trì năng lượng tốt, tạo không khí lớp học vui vẻ",
  "quản lý lớp tốt, giúp học sinh nhanh chóng tập trung và làm theo hướng dẫn",
];
const LEVELS = ["rất hiệu quả", "hiệu quả", "khá hiệu quả"];

function loadPhrases(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (Array.isArray(saved) && saved.length) return saved;
  } catch { /* dùng danh sách mặc định */ }
  return DEFAULTS;
}

type Props = {
  teacherName: string;
  unit: string;
  good: { number: string; hasGa: boolean }[];
  onInsert: (opening: string) => void;
};

export function AdminOpening({ teacherName, unit, good, onInsert }: Props) {
  const [phrases, setPhrases] = useState(loadPhrases);
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState<"cô" | "thầy">("cô");
  const [name, setName] = useState(teacherName);
  const [level, setLevel] = useState(LEVELS[0]);
  const [extra, setExtra] = useState("");

  const savePhrases = (next: string[]) => {
    setPhrases(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* bỏ qua */ }
  };
  const addPhrase = () => {
    const p = extra.trim().replace(/^(cô|thầy)\s+/i, "").replace(/[.\s]+$/, "");
    if (!p) return;
    if (!phrases.includes(p)) savePhrases([...phrases, p]);
    setPicked(prev => (prev.includes(p) ? prev : [...prev, p]));
    setExtra("");
  };
  const removePhrase = (p: string) => {
    savePhrases(phrases.filter(x => x !== p));
    setPicked(prev => prev.filter(x => x !== p));
  };
  // giữ thứ tự của danh sách, không theo thứ tự bấm
  const chosen = phrases.filter(p => picked.includes(p));
  const ready = chosen.length > 0 && name.trim().length > 0;
  const text = ready ? buildOpening({ title, name, unit, level, strengths: chosen }) : "";
  const field = { padding: "4px 8px", borderRadius: 8, border: "1px solid var(--c-line)", background: "var(--c-surface)", color: "var(--c-text)", font: "inherit" };

  return (
    <div style={{ border: "1px solid var(--c-line)", borderRadius: 10, padding: 12, marginBottom: 16, fontSize: 13, display: "grid", gap: 10 }}>
      <strong>Mở đầu báo cáo</strong>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <select aria-label="Cô hoặc thầy" value={title} onChange={e => setTitle(e.target.value as "cô" | "thầy")} style={field}>
          <option value="cô">Cô</option>
          <option value="thầy">Thầy</option>
        </select>
        <input aria-label="Tên giáo viên" value={name} onChange={e => setName(e.target.value)} style={{ ...field, width: 200 }} />
        <span>Lớp diễn ra</span>
        <select aria-label="Mức độ" value={level} onChange={e => setLevel(e.target.value)} style={field}>
          {LEVELS.map(l => <option key={l}>{l}</option>)}
        </select>
      </div>
      <div style={{ display: "grid", gap: 6 }}>
        {phrases.map(p => (
          <div key={p} style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
              <input type="checkbox" checked={picked.includes(p)} style={{ accentColor: "var(--c-brand)" }}
                onChange={() => setPicked(prev => (prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p]))} />
              {p}
            </label>
            <button type="button" title="Xoá khỏi danh sách" aria-label={`Xoá: ${p}`} onClick={() => removePhrase(p)}
              style={{ background: "none", border: "none", color: "var(--c-text-muted)", cursor: "pointer", padding: "0 4px" }}>×</button>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <input placeholder="Thêm điểm mạnh khác, ví dụ: đặt câu hỏi rõ ràng" value={extra} style={{ ...field, flex: 1 }}
          onChange={e => setExtra(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); addPhrase(); } }} />
        <button type="button" className="btn" disabled={!extra.trim()} onClick={addPhrase}>Thêm</button>
      </div>
      {good.length > 0 && (
        <div style={{ fontSize: 12, color: "var(--c-text-muted)" }}>
          Mục đã ✓: {good.map(g => g.number + (g.hasGa ? " (có GA)" : "")).join(", ")}
        </div>
      )}
      {text && <div style={{ padding: 10, borderRadius: 8, background: "var(--c-surface-soft)", lineHeight: 1.5 }}>{text}</div>}
      <div>
        <button type="button" className="btn" disabled={!ready} onClick={() => onInsert(text)}
          style={{ background: "var(--c-brand)", color: "white", border: "none", opacity: ready ? 1 : 0.5 }}>
          Đưa lên đầu báo cáo
        </button>
      </div>
    </div>
  );
}
