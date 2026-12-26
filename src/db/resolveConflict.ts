// src/db/resolveConflict.ts
// Logic thuần cho conflict: chọn bản nào thì được đúng bản đó.
import { signature, toMs } from "./localObservation";

export type Source = "local" | "server";

export type FieldKey =
  | "status" | "performance_rating" | "adminSummaryVN"
  | "teacherName" | "schoolName" | "campus" | "unit" | "lesson" | "supportType" | "date";

export const FIELD_LABELS: Record<FieldKey, string> = {
  status: "Status",
  performance_rating: "Rating",
  adminSummaryVN: "Admin summary",
  teacherName: "Teacher",
  schoolName: "School",
  campus: "Campus",
  unit: "Unit",
  lesson: "Lesson",
  supportType: "Support type",
  date: "Date",
};
export const FIELD_KEYS = Object.keys(FIELD_LABELS) as FieldKey[];

export interface IndicatorChoice {
  id: string;
  local?: any;
  server?: any;
  source: Source;
  edited?: string; // comment sửa tay
  reviewed: boolean;
}

export function listOf(o: any): any[] {
  const raw = Array.isArray(o?.indicators) ? o.indicators : o?.indicators?.indicators || [];
  return raw.map((i: any, n: number) => ({
    ...i,
    sortOrder: typeof i.sortOrder === "number" ? i.sortOrder : (n + 1) * 1000,
  }));
}

const ratingOf = (o: any) => o?.performance_rating || listOf(o)[0]?.performance_rating || null;
const teacherIdOf = (o: any) => o?.teacher_id || o?.meta?.teacher_id || null;
const gsIdOf = (o: any) => o?.grapeseed_id || o?.meta?.grapeseed_id || null;

export function valueOf(o: any, key: FieldKey): string | null {
  if (key === "status") return o?.status || "draft";
  if (key === "performance_rating") return ratingOf(o);
  if (key === "adminSummaryVN") return o?.adminSummaryVN ?? o?.admin_summary_vn ?? null;
  // Bản ghi cũ có thể thiếu meta, khi đó lấy từ cột của server
  const columns: Record<string, string> = {
    teacherName: "teacher_name", schoolName: "school_name", campus: "campus",
    unit: "unit", lesson: "lesson", supportType: "support_type", date: "observation_date",
  };
  return o?.meta?.[key] ?? o?.[columns[key]] ?? null;
}

export function fieldDiffers(local: any, server: any, key: FieldKey): boolean {
  if ((valueOf(local, key) || "") !== (valueOf(server, key) || "")) return true;
  if (key !== "teacherName") return false;
  const a = teacherIdOf(local), b = teacherIdOf(server);
  return !!a && !!b && a !== b;
}

// Các thuộc tính khác nhau của một indicator (rating được chọn riêng ở trên)
export function indicatorDiff(c: IndicatorChoice): string[] {
  if (!c.local || !c.server) return ["existence"];
  const keys = new Set([...Object.keys(c.local), ...Object.keys(c.server)]);
  keys.delete("performance_rating");
  const one = (o: any, k: string) => signature({ indicators: [{ sortOrder: 0, [k]: o[k] }] });
  return [...keys].filter((k) => one(c.local, k) !== one(c.server, k));
}

export function buildChoices(local: any, server: any, source: Source): IndicatorChoice[] {
  const mine = listOf(local);
  const theirs = listOf(server);
  const ids = [...new Set([...mine, ...theirs].map((i) => i.id))];
  return ids.map((id) => ({
    id,
    local: mine.find((i) => i.id === id),
    server: theirs.find((i) => i.id === id),
    source,
    reviewed: false,
  }));
}

export function buildResolved(
  local: any,
  server: any,
  fields: Record<FieldKey, Source>,
  choices: IndicatorChoice[]
) {
  const side = (s: Source) => (s === "server" ? server : local);
  const pick = (k: FieldKey) => valueOf(side(fields[k]), k);

  const rating = pick("performance_rating");
  const summary = pick("adminSummaryVN");
  const teacherSide = side(fields.teacherName);
  const otherSide = teacherSide === server ? local : server;
  const sameName = valueOf(local, "teacherName") === valueOf(server, "teacherName");
  const teacherId = teacherIdOf(teacherSide) || (sameName ? teacherIdOf(otherSide) : null);
  const gsId = gsIdOf(teacherSide) || (sameName ? gsIdOf(otherSide) : null);

  const indicators = choices.flatMap((c) => {
    const base = c.source === "server" ? c.server : c.local;
    if (!base) return []; // bản được chọn không có indicator này
    return [{
      ...base,
      ...(c.edited !== undefined ? { commentText: c.edited } : {}),
      performance_rating: rating,
    }];
  });

  // Key email/merge/workbook: server đúng hơn. Key nội dung: theo lựa chọn.
  const meta: any = { ...local.meta, ...server.meta, teacher_id: teacherId, grapeseed_id: gsId };
  FIELD_KEYS.slice(3).forEach((k) => { meta[k] = pick(k) ?? ""; });

  const serverMs = toMs(server.updated_at);
  return {
    ...local, // scratchpad và dữ liệu chỉ có trên máy được giữ lại
    teacher_id: teacherId,
    grapeseed_id: gsId,
    meta,
    indicators,
    status: pick("status"),
    performance_rating: rating,
    adminSummaryVN: summary,
    clearSummary: summary === null, // cho phép push xoá summary trên server
    lastSync: serverMs,
    updatedAt: Math.max(Date.now(), serverMs + 1),
    hasLocalEdits: true,
  };
}

// Kết quả giống hệt server thì không cần push
export function matchesServer(resolved: any, server: any): boolean {
  const canon = (o: any) =>
    signature({
      meta: Object.fromEntries(FIELD_KEYS.slice(3).map((k) => [k, valueOf(o, k)])),
      status: valueOf(o, "status"),
      adminSummaryVN: valueOf(o, "adminSummaryVN"),
      indicators: listOf(o)
        .map(({ performance_rating, ...i }: any) => i)
        .sort((a: any, b: any) => String(a.id).localeCompare(String(b.id))),
    });
  return (
    canon(resolved) === canon(server) &&
    ratingOf(resolved) === ratingOf(server) &&
    teacherIdOf(resolved) === teacherIdOf(server)
  );
}

export function asSynced(resolved: any, server: any) {
  const at = toMs(server.updated_at);
  return { ...resolved, updatedAt: at, lastSync: at, hasLocalEdits: false, clearSummary: undefined };
}
