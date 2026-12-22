// src/RecordingReview.tsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import { get, set } from "idb-keyval";
import { supabase } from "./supabaseClient";
const API = import.meta.env.VITE_API_BASE_URL || "http://localhost:4000";
const STORE = "speech-review-v2";
const SR = 16000;
const CATS = {
  mis: "Mispronunciation", del: "Deletion of final consonant", add: "Addition of final consonant",
  inton: "Intonation", sva: "Subject - Verb agreement", tense: "Tenses", plural: "Plural/Singular nouns",
  form: "Word form", article: "Articles", expr: "Expressions",
};
type Cat = keyof typeof CATS;
const GRAMMAR: Cat[] = ["sva", "tense", "plural", "form", "article", "expr"];
interface Ph { p: string; score: number; heard: string }
interface W { w: string; start: number; end: number; score: number; ph: Ph[]; utt: number }
interface Item {
  id: string; a: number; b: number; cat: Cat; text: string; sounds: string[];
  detail: string; sure: boolean; status: "auto" | "ok" | "no";
}
interface Utt { words: Omit<W, "utt">[]; prosody?: number }
interface Section { q: boolean; a: number; b: number }
export async function speechFetch(path: string, body?: unknown) {
  const { data } = await supabase.auth.getSession();
  const r = await fetch(`${API}/api/speech/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${data.session?.access_token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json();
  if (!r.ok) throw new Error(json.error || `Lỗi ${r.status}`);
  return json;
}
/* ---------- audio ---------- */
const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
async function decode(file: File): Promise<Float32Array> {
  const ctx = new AudioContext();
  const src = await ctx.decodeAudioData(await file.arrayBuffer());
  await ctx.close();
  const off = new OfflineAudioContext(1, Math.ceil(src.duration * SR), SR);
  const node = off.createBufferSource();
  node.buffer = src;
  node.connect(off.destination);
  node.start();
  return (await off.startRendering()).getChannelData(0);
}
function wavFile(pcm: Float32Array): File {
  const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); view.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, SR, true); view.setUint32(28, SR * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  str(36, "data"); view.setUint32(40, pcm.length * 2, true);
  pcm.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new File([view.buffer], "audio.wav", { type: "audio/wav" });
}
// Cắt đoạn 15-25 giây, mỗi lần cắt ở chỗ im lặng nhất
function splitPoints(pcm: Float32Array): [number, number][] {
  const win = SR / 10;
  const energy: number[] = [];
  for (let i = 0; i + win <= pcm.length; i += win) {
    let sum = 0;
    for (let j = i; j < i + win; j++) sum += pcm[j] * pcm[j];
    energy.push(sum);
  }
  const out: [number, number][] = [];
  let start = 0;
  while (start < pcm.length) {
    if (pcm.length - start <= 25 * SR) { out.push([start, pcm.length]); break; }
    const from = Math.floor((start + 15 * SR) / win);
    const to = Math.floor((start + 25 * SR) / win);
    let best = from;
    for (let w = from; w < to; w++) if (energy[w] < energy[best]) best = w;
    const cut = best * win + win / 2;
    out.push([start, cut]);
    start = cut;
  }
  return out;
}
function toUtt(json: any, offset: number): Utt | null {
  const best = json.NBest?.[0];
  if (!best?.Words?.length) return null;
  const sc = (o: any) => o?.PronunciationAssessment?.AccuracyScore ?? o?.AccuracyScore ?? 100;
  return {
    prosody: best.PronunciationAssessment?.ProsodyScore ?? best.ProsodyScore,
    words: best.Words.map((w: any) => ({
      w: String(w.Word), start: offset + w.Offset / 1e7, end: offset + (w.Offset + w.Duration) / 1e7,
      score: sc(w),
      ph: (w.Phonemes || []).map((p: any) => ({
        p: p.Phoneme, score: sc(p),
        heard: (p.PronunciationAssessment?.NBestPhonemes ?? p.NBestPhonemes)?.[0]?.Phoneme ?? "",
      })),
    })),
  };
}
async function once(pcm: Float32Array, offset: number): Promise<{ utt: Utt | null; covered: number }> {
  const { data } = await supabase.auth.getSession();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 40000);
  try {
    const r = await fetch(`${API}/api/speech/chunk`, {
      method: "POST", signal: ctrl.signal,
      headers: { Authorization: `Bearer ${data.session?.access_token}`, "Content-Type": "audio/wav" },
      body: wavFile(pcm),
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`Azure ${r.status}: ${text.slice(0, 150)}`);
    const json = JSON.parse(text);
    const words = json.NBest?.[0]?.Words || [];
    const last = words[words.length - 1];
    return { utt: toUtt(json, offset), covered: last ? (last.Offset + last.Duration) / 1e7 : 0 };
  } catch (e: any) {
    throw new Error(e.name === "AbortError" ? "quá 40 giây" : e.message);
  } finally {
    clearTimeout(timer);
  }
}
// Nếu Azure dừng sớm vì một quãng nghỉ dài, chấm tiếp phần còn lại của đoạn
async function assessChunk(pcm: Float32Array, offset: number): Promise<Utt[]> {
  const out: Utt[] = [];
  let from = 0;
  while (pcm.length / SR - from > 2) {
    const r = await once(pcm.subarray(Math.floor(from * SR)), offset + from);
    if (!r.utt || r.covered < 0.5) break;
    out.push(r.utt);
    from += r.covered + 0.05;
  }
  return out;
}
/* ---------- phân tích ---------- */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]/g, " ").split(/\s+/).filter(Boolean);
const tok = (s: string) => norm(s).join("");
function lcsSpan(q: string[], s: string[], p: number, len: number) {
  const n = Math.min(len, s.length - p), m = q.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = q[i - 1] === s[p + j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  let i = m, j = n, content = 0, first = -1, last = -1, fq = 0, lq = 0;
  while (i > 0 && j > 0) {
    if (q[i - 1] === s[p + j - 1]) {
      if (last < 0) { last = p + j - 1; lq = i - 1; }
      first = p + j - 1; fq = i - 1;
      if (!STOP.has(q[i - 1])) content++;
      i--; j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) i--; else j--;
  }
  return { content, first, last, fq, lq };
}
// Tách câu hỏi bằng cách so khớp với danh sách câu hỏi (không dùng AI).
// Chỉ tính các từ nội dung, nên nghe sai vài từ nhỏ vẫn khớp.
function markQuestions(words: W[], questions: string[]): { mark: Uint8Array; found: number } {
  const s = words.map((w) => tok(w.w));
  const mark = new Uint8Array(words.length);
  const found = questions.map((q) => {
    const qt = norm(q), cw = qt.filter((x) => !STOP.has(x)), cset = new Set(cw);
    let best = { score: 0, content: 0, first: -1, last: -1, fq: 0, lq: 0 };
    for (let p = 0; p < s.length; p++) {
      if (!cset.has(s[p])) continue;
      const r = lcsSpan(qt, s, p, qt.length + 8);
      const score = r.content / Math.max(cw.length, 1);
      if (score > best.score) best = { ...r, score };
    }
    return { ...best, m: qt.length };
  }).filter((r) => r.score >= 0.5 && r.content >= 3 && r.first >= 0).sort((x, y) => y.score - x.score);
  let n = 0;
  for (const r of found) {
    const a = Math.max(0, r.first - r.fq), b = Math.min(words.length - 1, r.last + (r.m - 1 - r.lq));
    let overlap = 0;
    for (let i = a; i <= b; i++) overlap += mark[i];
    if (overlap > (b - a + 1) * 0.3) continue;
    for (let i = a; i <= b; i++) mark[i] = 1;
    n++;
  }
  return { mark, found: n };
}
function makeSections(words: W[], qmark: Uint8Array): Section[] {
  const out: Section[] = [];
  let uc = 0;
  words.forEach((w, i) => {
    const q = !!qmark[i], last = out[out.length - 1];
    const newUtt = i > 0 && words[i - 1].utt !== w.utt;
    if (last && last.q === q && !(!q && newUtt && uc >= 4)) { last.b = i; if (newUtt) uc++; }
    else { out.push({ q, a: i, b: i }); uc = 0; }
  });
  return out;
}
const STOP = new Set("a an the of to in on at and or but my your his her our their i you he she it we they is am are was were be been do does did have has had this that these those there for with as so if me him them us not no yes yeah oh uh um what why how who when where would could can will your about some any also then than which".split(" "));
const CONS = "p b t d k g ɡ f v θ ð s z ʃ ʒ tʃ dʒ m n ŋ l r ɹ".split(" ");
// Ngưỡng điểm là điểm khởi đầu, chỉnh theo bài thật
function pronItems(words: W[]): Item[] {
  return words.flatMap((w, i): Item[] => {
    if (STOP.has(w.w) || !w.ph.length) return [];
    const weak = w.ph.filter((p) => p.score < 50);
    const minP = Math.min(...w.ph.map((p) => p.score));
    const last = w.ph[w.ph.length - 1];
    const detail = `${Math.round(w.score)} điểm. ` + weak.map((p) =>
      p.heard && p.heard !== p.p ? `/${p.p}/ nghe như /${p.heard}/` : `/${p.p}/ yếu`).join(", ");
    if (CONS.includes(last.p) && last.score < 60 && w.score < 85) {
      return [{
        id: `p${i}`, a: i, b: i, cat: "del", text: `${w.w} (/${last.p}/)`, sounds: [],
        detail: `${Math.round(w.score)} điểm. Âm cuối /${last.p}/ ${Math.round(last.score)} điểm`,
        sure: last.score < 50 && w.score < 80, status: "auto"
      }];
    }
    if (w.score < 75 || minP < 50) {
      return [{
        id: `p${i}`, a: i, b: i, cat: "mis", text: w.w, sounds: weak.map((p) => p.p), detail,
        sure: w.score < 60 || (minP < 35 && w.score < 85), status: "auto"
      }];
    }
    return [];
  });
}
function grammarItems(words: W[], blocks: Section[], errors: any[]): Item[] {
  return errors.flatMap((e, n): Item[] => {
    const blk = blocks[e.i];
    if (!blk || !(GRAMMAR as string[]).includes(e.category)) return [];
    const q = norm(e.original);
    const toks: string[] = [];
    for (let i = blk.a; i <= blk.b; i++) toks.push(tok(words[i].w));
    let at = toks.findIndex((_, i) => q.every((x, k) => toks[i + k] === x));
    if (at < 0) at = 0;
    const a = blk.a + at, b = Math.min(blk.b, a + Math.max(q.length, 1) - 1);
    return [{
      id: `g${n}`, a, b, cat: e.category, text: `${e.original} → ${e.fix}`, sounds: [],
      detail: "ngữ pháp", sure: true, status: "auto"
    }];
  });
}
function buildNote(items: Item[], prosody: number | null) {
  const ok = items.filter((i) => i.status === "ok");
  const list = (c: Cat) => [...new Set(ok.filter((i) => i.cat === c).map((i) => i.text))].join("; ");
  const canon = (p: string) => (p === "ɹ" ? "r" : p === "ɡ" ? "g" : p);
  const groups = new Map<string, Set<string>>();
  ok.filter((i) => i.cat === "mis").forEach((it) => it.sounds.forEach((raw) => {
    const key = `/${canon(raw)}/`;
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key)!.add(it.text);
  }));
  const sounds = [...groups].sort((x, y) => y[1].size - x[1].size)
    .map(([k, ws]) => `\n      * ${k}: ${[...ws].join(", ")}.`).join("");
  return `*Note:
- Pronunciation:
* Mispronunciation of words/ sounds:
   * Sounds: Issues with:${sounds}
   * Words: ${list("mis")}
* Deletion of final consonant sounds: ${list("del")}
* Addition of final consonant sounds: ${list("add")}
* Intonation: ${list("inton")}
- Grammar:
* Subject - Verb agreement: ${list("sva")}
* Tenses: ${list("tense")}
* Plural/Singular nouns: ${list("plural")}
* Word form: ${list("form")}
* Articles: ${list("article")}
* Expressions: ${list("expr")}
- Communication:
`;
}
/* ---------- giao diện ---------- */
const CSS = `
.rr{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:16px;padding:16px;align-items:start}
.rr-bar{position:sticky;top:0;z-index:5;background:#0b1220;border:1px solid #334155;border-radius:10px;padding:8px 12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px}
.rr-b{background:#1e293b;color:#f8fafc;border:1px solid #334155;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:13px}
.rr-b:hover{background:#334155}.rr-b.on{background:#4f46e5}
.rr-sec{margin:0 0 18px}.rr-q{color:#94a3b8;font-size:14px;border-left:3px solid #475569;padding-left:10px}
.rr-lab{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#94a3b8;margin-bottom:4px;display:flex;gap:8px;align-items:center}
.rr-txt{font-size:18px;line-height:2}
.rr-w{cursor:pointer;border-radius:3px;padding:0 1px}.rr-w:hover{background:#1e293b}
.rr-mis{text-decoration:underline solid #ef4444 2px;text-underline-offset:5px;color:#fecaca}
.rr-del{text-decoration:underline dotted #f59e0b 2px;text-underline-offset:5px;color:#fde68a}
.rr-gram{text-decoration:underline wavy #38bdf8;text-underline-offset:5px}
.rr-man{text-decoration:underline solid #a78bfa 2px;text-underline-offset:5px}
.rr-ok{background:rgba(34,197,94,.2)}
.rr-act{background:#facc15!important;color:#000!important}
.rr-sel{outline:2px solid #f8fafc}
.rr-pop{position:fixed;z-index:20;width:300px;background:#0f172a;border:1px solid #64748b;border-radius:10px;padding:12px;box-shadow:0 10px 30px rgba(0,0,0,.6);font-size:13px;display:grid;gap:8px}
.rr-side{position:sticky;top:12px;background:#0f172a;border:1px solid #334155;border-radius:10px;padding:12px;font-size:13px}
.rr-side pre{white-space:pre-wrap;font-size:12px;margin:8px 0}
`;
const Word = React.memo(function Word(p: { i: number; t: string; cls: string; click: (e: React.MouseEvent, i: number) => void }) {
  return <span id={`rr-w-${p.i}`} className={`rr-w ${p.cls}`} onClick={(e) => p.click(e, p.i)}>{p.t} </span>;
});
export default function RecordingReview({ isActive = true }: { isActive?: boolean }) {

  const [wav, setWav] = useState<Blob | null>(null);
  const [words, setWords] = useState<W[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [prosody, setProsody] = useState<number | null>(null);
  const [questions, setQuestions] = useState<string[]>([]);
  const [phase, setPhase] = useState("");
  const [groqMsg, setGroqMsg] = useState("");
  const [showMaybe, setShowMaybe] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [qMan, setQMan] = useState<[number, number, boolean][]>([]);
  const [pop, setPop] = useState<{ i: number; x: number; y: number } | null>(null);
  const [addCat, setAddCat] = useState<Cat>("add");
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [url, setUrl] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const stopAt = useRef(Infinity);
  const cancel = useRef(false);
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => { });
  const busy = phase.endsWith("…");
  useEffect(() => {
    speechFetch("access").then((r) => setQuestions(r.questions || [])).catch(() => { });
    get(STORE).then((s) => { if (s) { setWav(s.wav); setWords(s.words); setItems(s.items); setProsody(s.prosody ?? null); setQMan(s.qMan || []); } });
  }, []);
  useEffect(() => { if (wav && words.length) set(STORE, { wav, words, items, prosody, qMan }); }, [wav, words, items, prosody, qMan]);
  useEffect(() => {
    if (!wav) return;
    const u = URL.createObjectURL(wav);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [wav]);
  useEffect(() => {
    let id = 0, last = 0;
    const tick = (ts: number) => {
      const a = audio.current;
      if (a) {
        if (a.currentTime >= stopAt.current) { stopAt.current = Infinity; a.pause(); }
        if (ts - last > 90) { last = ts; setT(a.currentTime); }
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [url]);
  useEffect(() => {
    if (!isActive && audio.current && !audio.current.paused) {
      stopAt.current = Infinity;
      audio.current.pause();
    }
  }, [isActive]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => keyRef.current(e);
    const close = () => setPop(null);
    window.addEventListener("keydown", k);
    window.addEventListener("scroll", close);
    return () => { window.removeEventListener("keydown", k); window.removeEventListener("scroll", close); };
  }, []);
  const qm = useMemo(() => markQuestions(words, questions), [words, questions]);
  const qmark = useMemo(() => {
    const m = Uint8Array.from(qm.mark);
    qMan.forEach(([a, b, f]) => { for (let i = a; i <= b && i < m.length; i++) m[i] = f ? 1 : 0; });
    return m;
  }, [qm, qMan]);
  const sentence = (i: number): [number, number] => {
    let a = i, b = i;
    while (a > 0 && words[a].start - words[a - 1].end <= 0.7) a--;
    while (b < words.length - 1 && words[b + 1].start - words[b].end <= 0.7) b++;
    return [a, b];
  };
  const sections = useMemo(() => makeSections(words, qmark), [words, qmark]);
  const visible = useMemo(
    () => items.filter((i) => i.status !== "no" && (i.sure || showMaybe || i.status === "ok")).sort((x, y) => x.a - y.a),
    [items, showMaybe]);
  const marks = useMemo(() => {
    const m = new Map<number, Item>();
    visible.forEach((it) => { for (let i = it.a; i <= it.b; i++) if (!m.has(i)) m.set(i, it); });
    return m;
  }, [visible]);
  const active = useMemo(() => {
    let lo = 0, hi = words.length - 1, r = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (words[mid].start <= t) { r = mid; lo = mid + 1; } else hi = mid - 1; }
    return r >= 0 && t < words[r].end + 0.25 ? r : -1;
  }, [t, words]);
  const playRange = (s: number, e: number) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = Math.max(0, s - 0.5);
    stopAt.current = e + 0.4;
    a.play();
  };
  const playSentence = (i: number) => {
    let a = i, b = i;
    while (a > 0 && words[a - 1].utt === words[i].utt) a--;
    while (b < words.length - 1 && words[b + 1].utt === words[i].utt) b++;
    playRange(words[a].start, words[b].end);
  };
  const update = (id: string, patch: Partial<Item>) => setItems((all) => all.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const step = (dir: number) => {
    if (!visible.length) return;
    let idx = sel ? visible.findIndex((i) => i.id === sel) + dir
      : dir > 0 ? visible.findIndex((i) => words[i.a].start > t) : visible.filter((i) => words[i.a].start < t - 1).length - 1;
    idx = Math.max(0, Math.min(visible.length - 1, idx < 0 && dir > 0 ? visible.length - 1 : idx));
    const it = visible[idx];
    setSel(it.id);
    setPop(null);
    playRange(words[it.a].start, words[it.b].end);
    document.getElementById(`rr-w-${it.a}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  keyRef.current = (e) => {
    // Bỏ qua nếu không ở tab Recording
    if (!isActive) return;

    // Bỏ qua khi đang giữ phím tắt hệ thống (Ctrl/Cmd/Alt)
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Bỏ qua khi đang gõ trong input/select/textarea hoặc editor contentEditable
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName) ||
        target.isContentEditable ||
        Boolean(target.closest('[contenteditable="true"], [contenteditable=""]')))
    ) {
      return;
    }
    const a = audio.current;
    if (!a) return;
    if (e.code === "Space") { e.preventDefault(); a.paused ? a.play() : a.pause(); }
    else if (e.key === "ArrowLeft") a.currentTime = Math.max(0, a.currentTime - 5);
    else if (e.key === "ArrowRight") a.currentTime += 5;
    else if (e.key === "n") step(1);
    else if (e.key === "p") step(-1);
    else if (e.key === "c" && sel) { update(sel, { status: "ok" }); step(1); }
    else if (e.key === "x" && sel) { update(sel, { status: "no" }); step(1); }
  };
  const onWord = (e: React.MouseEvent, i: number) => {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setSel(marks.get(i)?.id ?? null);
    setPop({ i, x: Math.min(r.left, window.innerWidth - 320), y: Math.min(r.bottom + 6, window.innerHeight - 260) });
  };
  const runGroq = async (ws: W[], qm: Uint8Array) => {
    setGroqMsg("Groq đang bắt ngữ pháp…");
    try {
      const blocks = makeSections(ws, qm).filter((s) => !s.q);
      const lines = blocks.map((s) => ws.slice(s.a, s.b + 1).map((w) => w.w).join(" "));
      const r = await speechFetch("analyze", { lines });
      const g = grammarItems(ws, blocks, r.errors || []);
      setItems((old) => [...old.filter((i) => !i.id.startsWith("g")), ...g]);
      setGroqMsg(`Groq: ${g.length} lỗi ngữ pháp${r.dropped ? ` (bỏ ${r.dropped} lỗi sai định dạng)` : ""}`);
    } catch (e: any) {
      setGroqMsg(`⚠ ${e.message}`);
    }
  };
  const run = async (file?: File) => {
    if (!file) return;
    cancel.current = false;
    setSel(null); setPop(null); setGroqMsg(""); setQMan([]);
    try {
      setPhase("Đang đọc audio…");
      const pcm = await decode(file);
      setWav(wavFile(pcm));
      setWords([]); setItems([]);
      const cuts = splitPoints(pcm);
      const utts: Utt[] = [];
      const failed: string[] = [];
      for (let c = 0; c < cuts.length; c++) {
        if (cancel.current) break;
        setPhase(`Đoạn ${c + 1}/${cuts.length} đang chấm…`);
        const [from, to] = cuts[c];
        for (let attempt = 0; attempt < 2; attempt++) {
          try { utts.push(...(await assessChunk(pcm.subarray(from, to), from / SR))); break; }
          catch (e) { if (attempt === 1) failed.push(`${mmss(from / SR)} (${(e as Error).message})`); }
        }
        setWords(utts.flatMap((u, ui) => u.words.map((w) => ({ ...w, utt: ui }))));
      }
      const ws = utts.flatMap((u, ui) => u.words.map((w) => ({ ...w, utt: ui })));
      if (!ws.length) throw new Error("Không nhận được giọng nói");
      const ps = utts.map((u) => u.prosody).filter((x): x is number => typeof x === "number");
      setProsody(ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : null);
      setItems(pronItems(ws));
      setPhase(failed.length ? `Đoạn chưa chấm được: ${failed.join("; ")}` : "");
      if (!cancel.current) await runGroq(ws, markQuestions(ws, questions).mark);
    } catch (e: any) {
      setPhase(e.message);
    }
  };
  const note = buildNote(items, prosody);
  const okCount = items.filter((i) => i.status === "ok").length;
  const popItem = pop && sel ? items.find((i) => i.id === sel) : undefined;
  const pw = pop ? words[pop.i] : undefined;
  return (
    <div ref={rootRef} onClick={() => setPop(null)}>
      <style>{CSS}</style>
      <div className="rr">
        <div>
          <div className="rr-bar">
            <label className="rr-b">
              📂 Chọn audio
              <input type="file" accept="audio/*" hidden disabled={busy}
                onChange={(e) => { run(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            {busy && <button className="rr-b" onClick={() => { cancel.current = true; }}>Dừng</button>}
            <audio ref={audio} src={url} onLoadedMetadata={(e) => setDur(e.currentTarget.duration)} />
            {url && <>
              <button className="rr-b" onClick={() => (audio.current!.paused ? audio.current!.play() : audio.current!.pause())}>⏯</button>
              <input type="range" min={0} max={dur || 1} step={0.1} value={t} style={{ flex: 1, minWidth: 120 }}
                onChange={(e) => { stopAt.current = Infinity; audio.current!.currentTime = Number(e.target.value); }} />
              <span>{mmss(t)} / {mmss(dur)}</span>
              {[0.75, 1, 1.25].map((s) => (
                <button key={s} className="rr-b" onClick={() => { audio.current!.playbackRate = s; }}>{s}x</button>
              ))}
              <button className="rr-b" onClick={() => step(-1)}>◀ Lỗi</button>
              <button className="rr-b" onClick={() => step(1)}>Lỗi ▶</button>
              <label><input type="checkbox" checked={showMaybe} onChange={(e) => setShowMaybe(e.target.checked)} /> Hiện lỗi nghi ngờ</label>
            </>}
            <span style={{ width: "100%", fontSize: 12, opacity: 0.8 }}>
              {phase} {groqMsg}
              {words.length > 0 && questions.length > 0 && ` · Tách được ${qm.found}/${questions.length} câu hỏi`}
              {words.length > 0 && " · Phím: Space phát/dừng, ←→ ±5s, N/P lỗi sau/trước, C xác nhận, X bỏ"}
            </span>
          </div>
          {sections.map((s, k) => {
            let cap = true;
            const nodes = [];
            for (let i = s.a; i <= s.b; i++) {
              let tx = words[i].w.replace(/^i\b/, "I");
              if (cap) tx = tx[0].toUpperCase() + tx.slice(1);
              cap = false;
              if (i === s.b || words[i + 1].start - words[i].end > 0.7) { tx += "."; cap = true; }
              const it = marks.get(i);
              const cls = [
                it ? (it.cat === "mis" ? "rr-mis" : it.cat === "del" ? "rr-del" : GRAMMAR.includes(it.cat) ? "rr-gram" : "rr-man") : "",
                it?.status === "ok" ? "rr-ok" : "",
                i === active ? "rr-act" : "",
                it && it.id === sel ? "rr-sel" : "",
              ].join(" ");
              nodes.push(<Word key={i} i={i} t={tx} cls={cls} click={onWord} />);
            }
            return (
              <div key={k} className={`rr-sec ${s.q ? "rr-q" : ""}`}>
                <div className="rr-lab">
                  {s.q ? "🎤 Câu hỏi" : "🧑 Ứng viên"} · {mmss(words[s.a].start)}
                  <button className="rr-b" onClick={() => playRange(words[s.a].start, words[s.b].end)}>▶</button>
                </div>
                <div className={s.q ? "" : "rr-txt"}>{nodes}</div>
              </div>
            );
          })}
        </div>
        <aside className="rr-side">
          <b>Note</b> · đã xác nhận {okCount} lỗi
          {prosody != null && <span style={{ opacity: 0.7 }}> · Prosody {Math.round(prosody)}/100</span>}
          <pre>{note}</pre>
          <button className="rr-b on" onClick={() => navigator.clipboard.writeText(note).then(() => setGroqMsg("Đã copy note"))}>Copy note</button>{" "}
          <button className="rr-b" onClick={() => setItems((all) => all.map((i) => (i.sure && i.status === "auto" ? { ...i, status: "ok" } : i)))}>
            Xác nhận tất cả lỗi chắc
          </button>{" "}
          <button className="rr-b" disabled={busy || !words.length} onClick={() => runGroq(words, qmark)}>Chạy lại Groq</button>
          <p style={{ opacity: 0.7 }}>
            Gạch đỏ: phát âm sai · cam chấm: thiếu âm cuối · xanh lượn: ngữ pháp · nền xanh lá: đã xác nhận.
          </p>
        </aside>
      </div>
      {pop && pw && (
        <div className="rr-pop" style={{ left: pop.x, top: pop.y }} onClick={(e) => e.stopPropagation()}>
          <div>
            <b style={{ fontSize: 16 }}>{pw.w}</b>{" "}
            {pw.ph.map((p, k) => (
              <span key={k} style={{ marginRight: 4, color: p.score < 50 ? "#f87171" : p.score < 75 ? "#fbbf24" : "#4ade80" }}>{p.p}</span>
            ))}
          </div>
          <div>
            <button className="rr-b" onClick={() => playRange(pw.start, pw.end)}>▶ Nghe từ</button>{" "}
            <button className="rr-b" onClick={() => playSentence(pop.i)}>▶ Nghe cả câu</button>{" "}
            <button className="rr-b" onClick={() => { const [a, b] = sentence(pop.i); setQMan((m) => [...m, [a, b, !qmark[pop.i]]]); setPop(null); }}>
              {qmark[pop.i] ? "✕ Không phải câu hỏi" : "🎤 Đây là câu hỏi"}
            </button>
          </div>
          {popItem ? (
            <>
              <small>{popItem.detail}</small>
              <select className="select" value={popItem.cat} onChange={(e) => update(popItem.id, { cat: e.target.value as Cat })}>
                {Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <input className="input" value={popItem.text} onChange={(e) => update(popItem.id, { text: e.target.value })} />
              <div>
                <button className="rr-b on" onClick={() => update(popItem.id, { status: "ok" })}>✓ Xác nhận</button>{" "}
                <button className="rr-b" onClick={() => { update(popItem.id, { status: "no" }); setPop(null); }}>✕ Bỏ</button>
              </div>
            </>
          ) : (
            <div>
              <select className="select" value={addCat} onChange={(e) => setAddCat(e.target.value as Cat)}>
                {Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>{" "}
              <button className="rr-b on" onClick={() => {
                const id = `m${Date.now()}`;
                setItems((all) => [...all, { id, a: pop.i, b: pop.i, cat: addCat, text: pw.w, sounds: [], detail: "tự thêm", sure: true, status: "ok" }]);
                setSel(id);
              }}>＋ Thêm lỗi</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
