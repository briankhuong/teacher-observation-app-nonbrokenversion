import React, { useCallback, useEffect, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { supabase } from "./supabaseClient";
import { parseRows, similar, splitIndicators, validate } from "./utils/nextSteps";
import type { NextStep } from "./utils/nextSteps";
type Draft = Omit<NextStep, "indicators"> & { indicators: string; isNew: boolean };
const EMPTY: Draft = { code: "", indicators: "", use_when: "", en: "", teacher_en: "", vi: "", active: true, isNew: true };
const FIELDS = [
  ["use_when", "Dùng khi…"],
  ["en", "Tiếng Anh (chèn vào note)"],
  ["teacher_en", "Gửi giáo viên (You…)"],
  ["vi", "Báo cáo admin"],
] as const;
const input: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", background: "var(--c-surface)", color: "var(--c-text)",
  border: "1px solid var(--c-line)", borderRadius: 8, padding: 8, fontSize: 13,
};
export function NextStepsManager({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<NextStep[]>([]);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("next_steps").select("*").order("code");
    if (error) setMessage(`Không tải được bảng mã: ${error.message}`);
    else setList(data as NextStep[]);
  }, []);
  useEffect(() => { load(); }, [load]);
  const q = query.trim().toLowerCase();
  const shown = list.filter(s =>
    !q || [s.code, s.indicators.join(" "), s.use_when, s.en, s.vi].join(" ").toLowerCase().includes(q));
  const save = async () => {
    if (!draft) return;
    const { isNew, ...rest } = draft;
    const row: NextStep = { ...rest, code: rest.code.trim(), indicators: splitIndicators(rest.indicators) };
    const errors = validate(row);
    if (isNew && list.some(s => s.code === row.code)) errors.push("Mã này đã có");
    if (errors.length) return setMessage(errors.join(". "));
    setBusy(true);
    const stamped = { ...row, updated_at: new Date().toISOString() };
    const table = supabase.from("next_steps");
    // .select() để biết có dòng nào thực sự được ghi (RLS có thể chặn mà không báo lỗi)
    const { data, error } = isNew
      ? await table.insert(stamped).select()
      : await table.update(stamped).eq("code", row.code).select();
    setBusy(false);
    if (error || !data?.length) return setMessage(`Không lưu được: ${error?.message ?? "bạn chưa có quyền sửa"}`);
    setDraft(null);
    setMessage("Đã lưu.");
    load();
  };
  const importFile = async (file: File) => {
    setBusy(true);
    try {
      const wb = XLSX.read(await file.arrayBuffer());
      const sheet = wb.Sheets["Bảng mã"] ?? wb.Sheets[wb.SheetNames[0]];
      const { items, errors } = parseRows(XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" }));
      if (errors.length) return setMessage(`Chưa nhập gì. ${errors.join(" · ")}`);
      if (!items.length) return setMessage("File không có dòng nào.");
      const old = items.filter(i => list.some(s => s.code === i.code)).length;
      if (!window.confirm(`Nhập ${items.length - old} mã mới và ghi đè ${old} mã đã có?`)) return;
      const { data, error } = await supabase.from("next_steps")
        .upsert(items.map(i => ({ ...i, updated_at: new Date().toISOString() })), { onConflict: "code" })
        .select();
      if (error) return setMessage(`Không nhập được: ${error.message}`);
      setMessage(`Đã nhập ${data.length} mã.`);
      await load();
    } catch (e) {
      console.error(e);
      setMessage("Không đọc được file Excel.");
    } finally {
      setBusy(false);
    }
  };
  const near = draft ? similar(draft.en, list, draft.isNew ? "" : draft.code) : [];
  const edit = (s: NextStep) => { setMessage(""); setDraft({ ...s, indicators: s.indicators.join("; "), isNew: false }); };
  return (
    <div className="scratchpad-backdrop theme-modal" style={{ zIndex: 10000 }}>
      <div className="scratchpad-modal" style={{ maxWidth: 640, width: "100%", maxHeight: "90vh", display: "flex", flexDirection: "column" }}>
        <div className="scratchpad-header">
          <div className="scratchpad-title">Bảng mã ({list.length})</div>
          <button type="button" className="btn" onClick={onClose}>Đóng</button>
        </div>
        <div style={{ padding: 16, overflowY: "auto", display: "grid", gap: 10 }}>
          {message && <div role="status" style={{ color: "var(--c-on-warning)", fontSize: 12 }}>{message}</div>}
          {draft ? (
            <>
              <label style={{ fontSize: 12 }}>Mã
                <input style={input} value={draft.code} disabled={!draft.isNew}
                  onChange={e => setDraft({ ...draft, code: e.target.value.toLowerCase() })} />
              </label>
              <label style={{ fontSize: 12 }}>Indicator (nhiều mục thì ngăn bằng dấu ;)
                <input style={input} value={draft.indicators}
                  onChange={e => setDraft({ ...draft, indicators: e.target.value })} />
              </label>
              {FIELDS.map(([key, label]) => (
                <label key={key} style={{ fontSize: 12 }}>{label}
                  <textarea style={input} rows={key === "use_when" ? 1 : 3} value={draft[key]}
                    onChange={e => setDraft({ ...draft, [key]: e.target.value })} />
                </label>
              ))}
              {near.length > 0 && (
                <div style={{ fontSize: 12, color: "var(--c-brand)" }}>
                  Câu gần giống đã có:
                  {near.map(s => (
                    <button key={s.code} type="button" className="btn" style={{ display: "block", textAlign: "left", marginTop: 4 }}
                      onClick={() => edit(s)}>@{s.code}: {s.en}</button>
                  ))}
                </div>
              )}
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>Lưu</button>
                <button type="button" className="btn" onClick={() => setDraft(null)}>Huỷ</button>
                <label style={{ fontSize: 12, marginLeft: "auto", alignSelf: "center" }}>
                  <input type="checkbox" checked={draft.active}
                    onChange={e => setDraft({ ...draft, active: e.target.checked })} /> Đang dùng
                </label>
              </div>
            </>
          ) : (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input style={{ ...input, flex: "1 1 200px", width: "auto" }} placeholder="Tìm theo mã, mục, từ khóa"
                  value={query} onChange={e => setQuery(e.target.value)} />
                <button type="button" className="btn" onClick={() => { setMessage(""); setDraft(EMPTY); }}>+ Thêm</button>
                <button type="button" className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>
                  {busy ? "Đang nhập..." : "Nhập Excel"}
                </button>
                <input ref={fileRef} type="file" accept=".xlsx" hidden onChange={e => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) importFile(f);
                }} />
              </div>
              {shown.map(s => (
                <button key={s.code} type="button" onClick={() => edit(s)}
                  style={{ ...input, textAlign: "left", cursor: "pointer", opacity: s.active ? 1 : 0.5 }}>
                  <strong>@{s.code}</strong> · {s.indicators.join("; ")}{!s.active && " · đã ẩn"}
                  <div style={{ color: "var(--c-text-muted)", fontSize: 12 }}>{s.use_when}</div>
                  <div>{s.en}</div>
                </button>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
