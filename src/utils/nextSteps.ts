export type NextStep = {
  code: string; indicators: string[]; use_when: string;
  en: string; teacher_en: string; vi: string; active: boolean;
};
export type NextStepInput = Omit<NextStep, "active">;

export const splitIndicators = (s: string) =>
  s.split(";").map(x => x.trim().replace(/^'/, "")).filter(Boolean);

export function validate(s: NextStepInput): string[] {
  const errors: string[] = [];
  if (!/^[a-z0-9-]+$/.test(s.code)) errors.push("Mã chỉ gồm chữ thường không dấu, số và dấu -");
  if (!s.indicators.length) errors.push("Thiếu indicator");
  if (!s.en.trim()) errors.push("Thiếu câu tiếng Anh");
  if (/[|\[\]>]/.test(s.en)) errors.push("Câu tiếng Anh không được có | [ ] >");
  if (!s.teacher_en.trim()) errors.push("Thiếu câu cho giáo viên");
  if (!s.vi.trim()) errors.push("Thiếu câu tiếng Việt");
  return errors;
}

/** rows: mảng 2 chiều, dòng đầu là tiêu đề (code, Indicator, Dùng khi…, en…, teacher_en…, vi…) */
export function parseRows(rows: unknown[][]): { items: NextStepInput[]; errors: string[] } {
  const head = (rows[0] ?? []).map(h => String(h ?? "").trim().toLowerCase());
  const col = (prefix: string) => head.findIndex(h => h.startsWith(prefix));
  const at = {
    code: col("code"), indicators: col("indicator"), use_when: col("dùng khi"),
    en: col("en"), teacher_en: col("teacher_en"), vi: col("vi"),
  };
  const missing = Object.entries(at).filter(([, i]) => i < 0).map(([k]) => k);
  if (missing.length) return { items: [], errors: [`Thiếu cột: ${missing.join(", ")}`] };

  const items: NextStepInput[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  rows.slice(1).forEach((r, n) => {
    if (!r.some(v => String(v ?? "").trim())) return;
    const get = (i: number) => String(r[i] ?? "").trim();
    const item: NextStepInput = {
      code: get(at.code), indicators: splitIndicators(get(at.indicators)), use_when: get(at.use_when),
      en: get(at.en), teacher_en: get(at.teacher_en), vi: get(at.vi),
    };
    const bad = validate(item);
    if (seen.has(item.code)) bad.push("Trùng mã trong file");
    seen.add(item.code);
    if (bad.length) errors.push(`Dòng ${n + 2} (${item.code || "không mã"}): ${bad.join("; ")}`);
    else items.push(item);
  });
  return { items, errors };
}

/** Tìm câu gần giống theo tỉ lệ từ trùng nhau, để tránh tạo mã trùng ý */
export function similar(en: string, list: NextStep[], skip = ""): NextStep[] {
  const words = (s: string) => new Set(
    s.toLowerCase().match(/[a-z]{4,}/g)?.filter(w => !["teacher", "should", "could", "students"].includes(w)));
  const a = words(en);
  if (a.size < 3) return [];
  return list.filter(s => {
    if (s.code === skip) return false;
    const b = words(s.en);
    const same = [...a].filter(w => b.has(w)).length;
    return same / Math.min(a.size, b.size || 1) >= 0.6;
  }).slice(0, 3);
}
