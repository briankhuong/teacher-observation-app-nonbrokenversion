import { useEffect, useState } from "react";
import { get, set } from "idb-keyval";
export type Term = { en: string; vi: string };
const KEY = "user-glossary-v1";
export const loadGlossary = async () => (await get<Term[]>(KEY)) ?? [];
export function GlossaryTool() {
    const [picked, setPicked] = useState("");
    const [form, setForm] = useState<Term | null>(null);
    const [terms, setTerms] = useState<Term[]>([]);
    useEffect(() => {
        loadGlossary().then(setTerms);
        const read = () => {
            const el = document.activeElement;
            if (el?.closest("[data-glossary]")) return;
            const s = el instanceof HTMLTextAreaElement
                ? el.value.slice(el.selectionStart, el.selectionEnd)
                : window.getSelection()?.toString() ?? "";
            setPicked(s.trim().length <= 60 ? s.trim() : "");
        };
        document.addEventListener("selectionchange", read);
        document.addEventListener("mouseup", read);
        document.addEventListener("keyup", read);
        return () => {
            document.removeEventListener("selectionchange", read);
            document.removeEventListener("mouseup", read);
            document.removeEventListener("keyup", read);
        };
    }, []);
    const save = async (next: Term[]) => { await set(KEY, next); setTerms(next); };
    const add = async () => {
        const en = form?.en.trim(), vi = form?.vi.trim();
        if (!en || !vi) return;
        await save([{ en, vi }, ...terms.filter(t => t.en.toLowerCase() !== en.toLowerCase())]);
        setForm({ en: "", vi: "" });
    };
    return (
        <div data-glossary>
            <button type="button" className="btn"
                style={{ position: "fixed", right: 16, bottom: 16, zIndex: 900, background: "var(--c-brand)", color: "white" }}
                onPointerDown={e => e.preventDefault()}
                onClick={() => setForm({ en: picked, vi: "" })}>
                {picked ? `Thêm "${picked}" vào từ điển` : "Từ điển"}
            </button>
            {form && (
                <div className="scratchpad-backdrop theme-modal" style={{ zIndex: 1100 }}>
                    <div className="scratchpad-modal" style={{ maxWidth: 480, maxHeight: "80vh", overflowY: "auto" }}>
                        <label>Từ gốc
                            <input style={{ width: "100%" }} value={form.en}
                                onChange={e => setForm({ ...form, en: e.target.value })} />
                        </label>
                        <label>Cách dịch của bạn
                            <input style={{ width: "100%" }} value={form.vi}
                                onChange={e => setForm({ ...form, vi: e.target.value })} />
                        </label>
                        <button type="button" className="btn" onClick={add}>Lưu từ</button>
                        <button type="button" className="btn" onClick={() => setForm(null)}>Đóng</button>
                        {terms.map(t => (
                            <div key={t.en} style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
                                <span>{t.en} = {t.vi}</span>
                                <button type="button" className="btn"
                                    onClick={() => save(terms.filter(x => x.en !== t.en))}>Xoá</button>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}