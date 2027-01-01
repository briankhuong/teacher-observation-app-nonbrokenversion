// src/utils/gaReport.ts : phân loại bằng code, không dùng AI
export type GaItem = { id: string; indicator: string; context: string; evidence: string; impact: string; nextSteps: string; source?: string; sources?: string[] };
export type ParsedItem = GaItem & { source: string };
export type GaFlag = "includeInTrainerSummary" | "includeInTeacherPrep";
type Source = {
    number: string; title?: string; commentText?: string;
    includeInTrainerSummary?: boolean; includeInTeacherPrep?: boolean;
};
export function parseGaNotes(indicators: Source[], flag: GaFlag = "includeInTrainerSummary") {
    const items: ParsedItem[] = [];
    const errors: string[] = [];
    for (const ind of indicators) {
        if (!ind[flag]) continue;
        let found = 0;
        for (const line of (ind.commentText || "").split(/\r?\n/)) {
            const isGa = /\(\s*GA\s*\)/i.test(line);
            for (const m of line.matchAll(/\[([^\[\]]*)\]/g)) {
                const inner = m[1].trim();
                if (/^(OCR|Hints)$/i.test(inner)) continue;
                found++;
                const parts = inner.split("|").map(p => p.trim());
                if (!isGa) errors.push(`${ind.number}: dòng chứa [${inner}] thiếu (GA)`);
                else if (parts.length !== 3 || parts.some(p => !p))
                    errors.push(`${ind.number}: [${inner}] cần đủ 3 phần: evidence | impact | next steps`);
                else items.push({
                    id: `${ind.number}#${found}`, indicator: ind.number, context: ind.title || "",
                    evidence: parts[0], impact: parts[1], nextSteps: parts[2],
                    source: parts.join(" | "),
                });
            }
        }
        if (!found) errors.push(`${ind.number}: đã tick nhưng không có ngoặc vuông`);
    }
    return { items, errors };
}
/* ---------- Bản chuẩn bị cho giáo viên (lưu trong indicator.prep) ---------- */
export type PrepEntry = {
    source: string;       // nguyên văn ngoặc lúc xác nhận, dùng để biết ghi chú đã đổi chưa
    evidence: string; impact: string; nextSteps: string;   // bản tiếng Anh đã làm rõ
    teacherText: string;  // câu gửi giáo viên
    confirmedAt: number;
};
export type PrepDraft = ParsedItem & {
    original: { evidence: string; impact: string; nextSteps: string };
    teacherText: string;
    questions: string[];
    warnings: string[];
    toneRevised?: string;
    confirmed?: boolean;
    saved?: boolean;      // đã lưu trong indicator.prep
    dirty?: boolean;      // đã sửa/viết lại sau khi lưu
    feedback?: string;    // góp ý cho nút Regenerate
};
type WithPrep = Source & { prep?: PrepEntry[] };
export function currentSources(ind: Source): string[] {
    return parseGaNotes([{ ...ind, includeInTeacherPrep: true }], "includeInTeacherPrep").items.map(i => i.source);
}
export function validPrep(ind: WithPrep): PrepEntry[] {
    const now = currentSources(ind);
    return (ind.prep || []).filter(p => now.includes(p.source));
}
export function prepStatus(ind: WithPrep): "none" | "ok" | "stale" {
    if (!ind.includeInTeacherPrep) return "none";
    const need = new Set(currentSources(ind)).size;
    const have = new Set(validPrep(ind).map(p => p.source)).size;
    return need > 0 && have === need ? "ok" : "stale";
}
/* ---------- Điểm đã thêm vào báo cáo admin (lưu trong indicator.adminDone) ---------- */
export type AdminDoneEntry = { source: string; text: string; addedAt: number };
export const appendParagraph = (box: string | null | undefined, para: string) =>
    box && box.trim() ? `${box.trimEnd()}\n\n${para}` : para;
// chỉ xoá khi cả đoạn còn nguyên văn; trả về null nếu đã bị sửa tay
export function removeParagraph(box: string | null | undefined, para: string): string | null {
    const parts = (box || "").split(/\n\s*\n/);
    const at = parts.findIndex(p => p.trim() === para.trim());
    if (!para.trim() || at < 0) return null;
    parts.splice(at, 1);
    return parts.map(p => p.trim()).filter(Boolean).join("\n\n");
}
/* ---------- Gộp các điểm cùng tiêu chí thành một đoạn ---------- */
export function groupByIndicator(items: GaItem[]): GaItem[] {
    const join = (a: string, b: string) => `${a.trim().replace(/[.\s]+$/, "")}. ${b.trim()}`;
    const groups = new Map<string, GaItem>();
    for (const it of items) {
        const own = it.sources ?? (it.source ? [it.source] : []);
        const g = groups.get(it.indicator);
        if (!g) { groups.set(it.indicator, { ...it, sources: own }); continue; }
        groups.set(it.indicator, {
            ...g,
            evidence: join(g.evidence, it.evidence),
            impact: join(g.impact, it.impact),
            nextSteps: join(g.nextSteps, it.nextSteps),
            sources: [...(g.sources ?? []), ...own],
        });
    }
    return [...groups.values()];
}
/* ---------- Gọi server ---------- */
export type GaCard = GaItem & { text: string; warnings: string[]; approved?: boolean; feedback?: string };
export type ClarifiedItem = GaItem & {
    original: { evidence: string; impact: string; nextSteps: string };
    questions: string[]; warnings: string[]; confirmed?: boolean;
};
async function post<T>(url: string, body: unknown): Promise<T> {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
}
export const writeGaReport = (base: string, items: GaItem[], glossary: { en: string; vi: string }[] = []) =>
    post<{ cards: GaCard[] }>(`${base}/api/ga-report`, { items, glossary });
export const clarifyGaItems = (base: string, items: GaItem[]) =>
    post<{ items: ClarifiedItem[] }>(`${base}/api/ga-clarify`, { items });
export const prepareTeacherNotes = (base: string, items: ParsedItem[]) =>
    post<{ items: PrepDraft[] }>(`${base}/api/teacher-prep`, { items });