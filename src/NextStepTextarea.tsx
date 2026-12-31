import React, { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { get, set } from "idb-keyval";
import { supabase } from "./supabaseClient";
import type { NextStep } from "./utils/nextSteps";
type Step = NextStep & { usage_count: number };
type Props = Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string;
  indicator: string;
  onChange: (value: string) => void;
};
const CACHE = "next-steps-v1";
const ids = (s: string): string[] => s.match(/\d+\.\d+/g) ?? [];
const overlaps = (a: string, b: string) => ids(a).some(x => ids(b).includes(x));
const row: React.CSSProperties = {
  display: "block", width: "100%", textAlign: "left", border: "none", borderBottom: "1px solid var(--c-surface-soft)",
  background: "transparent", color: "var(--c-text)", padding: "8px 12px", fontSize: 13, cursor: "pointer",
};
export const NextStepTextarea = forwardRef<HTMLTextAreaElement, Props>(
  ({ value, indicator, onChange, onKeyDown, ...rest }, ref) => {
    const el = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(ref, () => el.current!);
    const [steps, setSteps] = useState<Step[]>([]);
    const [token, setToken] = useState<{ start: number; end: number; query: string } | null>(null);
    const [group, setGroup] = useState<string | null>(null); // null = mục đang ghi, "" = danh sách mục
    const [index, setIndex] = useState(0);
    const load = async () => {
      const cached = await get<Step[]>(CACHE);
      if (cached) setSteps(cached);
      const { data, error } = await supabase.from("next_steps").select("*")
        .eq("active", true).order("usage_count", { ascending: false }).order("code");
      if (error) return console.warn("Dùng bảng mã đã lưu trên máy", error.message);
      setSteps(data as Step[]);
      await set(CACHE, data);
    };
    const detect = (text: string, caret: number) => {
      const m = text.slice(0, caret).match(/(^|[\s|\[])@([^\s@|\[\]]*)$/);
      if (!m) return setToken(null);
      if (!token) { setGroup(null); load(); }
      setToken({ start: caret - m[2].length - 1, end: caret, query: m[2].toLowerCase() });
      setIndex(0);
    };
    const current = group || indicator;
    const matches = !token ? []
      : token.query
        ? steps.filter(s => [s.code, s.use_when, s.en, s.vi].join(" ").toLowerCase().includes(token.query))
          .sort((a, b) => Number(b.indicators.some(i => overlaps(i, indicator))) - Number(a.indicators.some(i => overlaps(i, indicator))))
        : group === "" ? [] : steps.filter(s => s.indicators.some(i => overlaps(i, current)));
    const groups = [...new Set(steps.flatMap(s => s.indicators))].sort();
    const pick = (step: Step) => {
      if (!token) return;
      onChange(value.slice(0, token.start) + step.en + value.slice(token.end));
      const caret = token.start + step.en.length;
      setToken(null);
      requestAnimationFrame(() => {
        el.current?.focus();
        el.current?.setSelectionRange(caret, caret);
      });
      supabase.from("next_steps").update({ usage_count: step.usage_count + 1 }).eq("code", step.code)
        .then(({ error }) => error && console.warn(error.message));
    };
    const keepFocus = (e: React.MouseEvent) => e.preventDefault();
    return (
      <div onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
        <textarea
          {...rest}
          ref={el}
          value={value}
          onChange={e => { onChange(e.target.value); detect(e.target.value, e.target.selectionStart); }}
          onBlur={() => setToken(null)}
          onKeyDown={e => {
            if (token && e.key === "Escape") return setToken(null);
            if (matches.length) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const d = e.key === "ArrowDown" ? 1 : -1;
                return setIndex((index + d + matches.length) % matches.length);
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                return pick(matches[index]);
              }
            }
            onKeyDown?.(e);
          }}
        />
        {token && (
          <div onMouseDown={keepFocus} style={{ border: "1px solid var(--c-line)", borderRadius: 8, background: "var(--c-surface)", maxHeight: 300, overflowY: "auto" }}>
            {!token.query && (
              <button type="button" style={{ ...row, color: "var(--c-brand)" }}
                onClick={() => { setGroup(group === "" ? null : ""); setIndex(0); }}>
                {group === "" ? `‹ Quay lại ${indicator}` : `${current} · ‹ Mục khác`}
              </button>
            )}
            {!token.query && group === "" && groups.map(g => (
              <button key={g} type="button" style={row} onClick={() => { setGroup(g); setIndex(0); }}>
                {g} ({steps.filter(s => s.indicators.includes(g)).length})
              </button>
            ))}
            {matches.map((s, i) => (
              <button key={s.code} type="button" onClick={() => pick(s)}
                ref={n => { if (i === index) n?.scrollIntoView({ block: "nearest" }); }}
                style={{ ...row, background: i === index ? "var(--c-surface-soft)" : "transparent" }}>
                <strong>@{s.code}</strong>
                <div style={{ color: "var(--c-text-muted)", fontSize: 12 }}>Dùng khi: {s.use_when}</div>
                <div>{s.en}</div>
              </button>
            ))}
            {!matches.length && group !== "" && <div style={{ ...row, cursor: "default" }}>Không có câu phù hợp</div>}
          </div>
        )}
      </div>
    );
  }
);
