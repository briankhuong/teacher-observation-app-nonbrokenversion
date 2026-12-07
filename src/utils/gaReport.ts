// src/utils/gaReport.ts : phân loại bằng code, không dùng AI
export type GaItem = { id: string; indicator: string; evidence: string; impact: string; nextSteps: string; context: string };
type Source = { number: string; commentText?: string; includeInTrainerSummary?: boolean; title?: string };
export function parseGaNotes(indicators: Source[]) {
    const items: GaItem[] = [];
    const errors: string[] = [];
    for (const ind of indicators) {
        if (!ind.includeInTrainerSummary) continue;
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
                    id: `${ind.number}#${found}`, indicator: ind.number,
                    evidence: parts[0], impact: parts[1], nextSteps: parts[2],
                    context: ind.title || ""
                });
            }
        }
        if (!found) errors.push(`${ind.number}: đã tick nhưng không có ngoặc vuông`);
    }
    return { items, errors };
}
export async function writeGaReport(base: string, items: GaItem[], glossary: { en: string; vi: string }[] = []) {
    const res = await fetch(`${base}/api/ga-report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, glossary }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as { cards: GaCard[] };
}
export type GaCard = GaItem & { text: string; warnings: string[]; approved?: boolean; feedback?: string };