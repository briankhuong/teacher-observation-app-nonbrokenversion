import { useState } from "react";
import type { CSSProperties } from "react";
import { buildOpening } from "./utils/adminOpening";

type Strength = { id: string; label: string; indicators: string; text: string };

const KEY = "admin-opening-strengths-v2";
const LEVELS = ["rất hiệu quả", "hiệu quả", "khá hiệu quả"];
const MAX_GOOD = 4;

// text: bắt đầu bằng động từ, không có "cô/thầy", không có dấu chấm cuối
const DEFAULTS: Strength[] = [
  { id: "s1", label: "Quản lý lớp", indicators: "2.1, 2.2", text: "quản lý lớp tốt, duy trì nền nếp rõ ràng và tạo môi trường học tập tích cực" },
  { id: "s2", label: "Giáo án", indicators: "3.1", text: "thực hiện đầy đủ và chính xác các hoạt động theo giáo án" },
  { id: "s3", label: "Học liệu", indicators: "3.4, 3.5, 5.1", text: "nắm vững học liệu và sử dụng chính xác, hiệu quả" },
  { id: "s4", label: "Theo dõi học sinh", indicators: "3.3, 6.1, 7.2", text: "quan sát học sinh sát sao và phản hồi kịp thời, giúp các em nói tiếng Anh chính xác hơn" },
  { id: "s5", label: "Đặt câu hỏi", indicators: "7.1", text: "đặt câu hỏi bám sát mục tiêu bài học và thu hút học sinh tham gia" },
  { id: "s6", label: "Chuyển tiếp", indicators: "7.3", text: "chuyển tiếp mượt mà giữa các hoạt động, góp phần củng cố nội dung bài học" },
  { id: "s7", label: "Năng lượng", indicators: "7.4, 8.1", text: "duy trì năng lượng tích cực qua biểu cảm và giọng nói, tạo không khí lớp học vui vẻ" },
  { id: "s8", label: "Thời gian suy nghĩ", indicators: "7.5", text: "dành đủ thời gian để học sinh suy nghĩ và trả lời bằng tiếng Anh" },
  { id: "s9", label: "Cử chỉ, động tác", indicators: "8.2, 8.5", text: "sử dụng cử chỉ, đạo cụ và động tác minh họa rõ ràng, giúp học sinh dễ hiểu bài" },
  { id: "s10", label: "Làm mẫu ngôn ngữ", indicators: "8.4", text: "làm mẫu ngôn ngữ chuẩn xác về phát âm, ngữ điệu và ngữ pháp để học sinh noi theo" },
];

function loadList(): Strength[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (Array.isArray(saved)) return saved;
  } catch { /* dùng danh sách mặc định */ }
  return DEFAULTS;
}
const numbers = (s: string): string[] => s.match(/\d+\.\d+/g) ?? [];

type Props = {
  teacherName: string;
  unit: string;
  good: { number: string; hasGa: boolean }[];
  onInsert: (opening: string) => void;
};

export function AdminOpening({ teacherName, unit, good, onInsert }: Props) {
  const [list, setList] = useState(loadList);
  const [picked, setPicked] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState<"cô" | "thầy">("cô");
  const [name, setName] = useState(teacherName);
  const [level, setLevel] = useState(LEVELS[0]);

  const save = (next: Strength[]) => {
    setList(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* bỏ qua */ }
  };
  const edit = (id: string, p: Partial<Strength>) => save(list.map(s => (s.id === id ? { ...s, ...p } : s)));
  const matches = (s: Strength) => good.filter(g => numbers(g.number).some(n => numbers(s.indicators).includes(n)));

  const usable = list.filter(s => s.label.trim() && s.text.trim());
  const suggested = usable.filter(s => matches(s).length > 0);
  const others = usable.filter(s => matches(s).length === 0);
  const chosen = usable.filter(s => picked.includes(s.id));
  const ready = chosen.length > 0 && name.trim().length > 0;
  const text = ready ? buildOpening({ title, name, unit, level, strengths: chosen.map(s => s.text) }) : "";

  const field: CSSProperties = { padding: "4px 8px", borderRadius: 8, border: "1px solid var(--c-line)", background: "var(--c-surface)", color: "var(--c-text)", font: "inherit" };
  const small: CSSProperties = { fontSize: 12, color: "var(--c-text-muted)" };

  const chip = (s: Strength) => {
    const on = picked.includes(s.id);
    const hasGa = matches(s).some(g => g.hasGa);
    return (
      <button key={s.id} type="button" aria-pressed={on} title={s.text}
        onClick={() => setPicked(prev => (on ? prev.filter(x => x !== s.id) : [...prev, s.id]))}
        style={{
          padding: "6px 12px", borderRadius: 999, font: "inherit", fontWeight: 600, cursor: "pointer",
          border: `1px solid ${on ? "var(--c-brand)" : "var(--c-line)"}`,
          background: on ? "var(--c-brand)" : "var(--c-surface)",
          color: on ? "var(--c-on-brand)" : "var(--c-text)",
        }}>
        {on ? "✓ " : ""}{s.label}
        {hasGa && <span style={{ fontWeight: 400, opacity: 0.8 }}> · có GA</span>}
      </button>
    );
  };
  const group = (label: string, items: Strength[]) => items.length > 0 && (
    <div style={{ display: "grid", gap: 6 }}>
      <div style={small}>{label}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{items.map(chip)}</div>
    </div>
  );

  return (
    <div style={{ border: "1px solid var(--c-line)", borderRadius: 10, padding: 12, marginBottom: 16, fontSize: 13, display: "grid", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <strong>Mở đầu báo cáo</strong>
        <button type="button" className="btn" onClick={() => setEditing(v => !v)}>{editing ? "Xong" : "Sửa danh sách"}</button>
      </div>

      {editing ? (
        <div style={{ display: "grid", gap: 8 }}>
          <div style={small}>Câu bắt đầu bằng động từ, không có "cô/thầy", không có dấu chấm cuối. Thay đổi được lưu ngay trên máy này.</div>
          {list.map(s => (
            <div key={s.id} style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              <input aria-label="Tên ngắn" placeholder="Tên ngắn" value={s.label} style={{ ...field, width: 150 }} onChange={e => edit(s.id, { label: e.target.value })} />
              <input aria-label="Indicator" placeholder="2.1, 2.2" value={s.indicators} style={{ ...field, width: 90 }} onChange={e => edit(s.id, { indicators: e.target.value })} />
              <input aria-label="Câu đầy đủ" placeholder="Câu đầy đủ" value={s.text} style={{ ...field, flex: "1 1 260px" }} onChange={e => edit(s.id, { text: e.target.value })} />
              <button type="button" aria-label={`Xoá ${s.label}`} title="Xoá"
                style={{ background: "none", border: "none", color: "var(--c-danger)", cursor: "pointer", fontSize: 16 }}
                onClick={() => { save(list.filter(x => x.id !== s.id)); setPicked(prev => prev.filter(x => x !== s.id)); }}>×</button>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn" onClick={() => save([...list, { id: `c${Date.now()}`, label: "", indicators: "", text: "" }])}>+ Thêm mục</button>
            <button type="button" className="btn" onClick={() => { if (window.confirm("Thay danh sách hiện tại bằng 10 mục mặc định?")) { save(DEFAULTS); setPicked([]); } }}>Khôi phục mặc định</button>
          </div>
        </div>
      ) : (
        <>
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
          {group("Gợi ý từ mục ✓", suggested)}
          {group(suggested.length ? "Khác" : "Điểm mạnh", others)}
          {chosen.length > MAX_GOOD && (
            <div style={{ fontSize: 12, color: "var(--c-on-warning)" }}>Đã chọn {chosen.length} ý. Nên giữ tối đa {MAX_GOOD} ý để đoạn mở đầu ngắn gọn.</div>
          )}
          {text && <div style={{ padding: 10, borderRadius: 8, background: "var(--c-surface-soft)", lineHeight: 1.5 }}>{text}</div>}
          <div>
            <button type="button" className="btn" disabled={!ready} onClick={() => onInsert(text)}
              style={{ background: "var(--c-brand)", color: "white", border: "none", opacity: ready ? 1 : 0.5 }}>
              Đưa lên đầu báo cáo
            </button>
          </div>
        </>
      )}
    </div>
  );
}
