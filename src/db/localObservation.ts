// src/db/localObservation.ts
// Một nơi duy nhất quyết định trạng thái đồng bộ. updated_at của server do trigger đặt;
// lastSync = updated_at server mà máy này đã khớp; updatedAt > lastSync = có sửa chưa đẩy.
import { get, set } from "idb-keyval";
import { supabase } from "../supabaseClient";
const keyOf = (id: string) => `obs-v1-${id}`;
export const toMs = (v: any): number => (v ? new Date(v).getTime() : 0);
export const isDirty = (o: any): boolean => (o?.updatedAt || 0) > (o?.lastSync || 0);
export type SyncStatus = "synced" | "local-changes" | "server-newer";
export function syncStatusOf(local: any, serverMs: number): SyncStatus {
  const lastSync = local?.lastSync || 0;
  if (lastSync && serverMs > lastSync + 1) return "server-newer";
  return !lastSync || isDirty(local) ? "local-changes" : "synced";
}
// So nội dung quan sát (bỏ qua email, link merge, scratchpad)
function stable(v: any): any {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object") {
    return Object.keys(v).sort().reduce((out: any, k) => {
      const x = stable(v[k]);
      if (x !== undefined && x !== null && x !== "" && x !== false) out[k] = x;
      return out;
    }, {});
  }
  return v;
}
export function signature(o: any): string {
  const list: any[] = Array.isArray(o?.indicators) ? o.indicators : o?.indicators?.indicators || [];
  const m = o?.meta || {};
  return JSON.stringify(stable({
    indicators: list.map((i, n) => ({ ...i, sortOrder: typeof i.sortOrder === "number" ? i.sortOrder : (n + 1) * 1000 })),
    status: o?.status || "draft",
    summary: o?.adminSummaryVN ?? o?.admin_summary_vn,
    meta: [m.teacherName, m.schoolName, m.campus, m.unit, m.lesson, m.supportType, m.date],
  }));
}
export function fromServerRow(row: any) {
  const at = toMs(row.updated_at);
  return {
    id: row.id,
    teacher_id: row.teacher_id,
    grapeseed_id: row.grapeseed_id,
    meta: row.meta || {},
    indicators: row.indicators || [],
    status: row.status || "draft",
    performance_rating: row.performance_rating ?? null,
    adminSummaryVN: row.admin_summary_vn ?? null,
    updatedAt: at,
    lastSync: at,
    hasLocalEdits: false,
  };
}
// Tự chữa bản ghi lệch mốc: chỉ khi nội dung giống hệt server
export async function reconcileAndStore(local: any, row: any, storageKey: string) {
  const serverMs = toMs(row.updated_at);
  if (!serverMs || syncStatusOf(local, serverMs) === "synced") return local;
  if (signature(local) !== signature(row)) return local;
  const fixed = { ...local, meta: { ...local.meta, ...row.meta }, updatedAt: serverMs, lastSync: serverMs, hasLocalEdits: false };
  await set(storageKey, fixed);
  return fixed;
}
const defined = (o: any) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== undefined));
// Workspace lưu: gộp với bản cũ, chỉ đánh dấu "có sửa" khi nội dung thật sự đổi
export function mergeForSave(existing: any, incoming: any) {
  const lastSync = Math.max(existing?.lastSync || 0, incoming.lastSync || 0);
  const picked = incoming.indicators?.[0]?.performance_rating; // null = người dùng chọn để trống
  const next: any = {
    ...existing,
    ...defined(incoming),
    meta: { ...existing?.meta, ...defined(incoming.meta) },
    performance_rating: picked !== undefined
      ? picked
      : incoming.performance_rating || existing?.performance_rating || null,
    adminSummaryVN: incoming.adminSummaryVN ?? existing?.adminSummaryVN ?? null,
    lastSync,
  };
  const unchanged = !!existing && signature(existing) === signature(next);
  next.updatedAt = unchanged ? existing.updatedAt : Math.max(Date.now(), lastSync + 1);
  next.hasLocalEdits = isDirty(next);
  return next;
}
// Ghi vài trường lên server (email, merge, summary) mà không làm lệch trạng thái
export async function patchServer(
  id: string,
  patch: { meta?: any; columns?: Record<string, any>; local?: Record<string, any> }
) {
  const { data: before, error: readError } = await supabase
    .from("observations").select("meta, updated_at").eq("id", id).maybeSingle();
  if (readError) throw readError;
  let afterMs = 0;
  if (before) {
    const body: any = { ...patch.columns };
    if (patch.meta) body.meta = { ...(before.meta || {}), ...patch.meta };
    const { data, error } = await supabase
      .from("observations").update(body).eq("id", id).select("updated_at").single();
    if (error) throw error;
    afterMs = toMs(data.updated_at);
  }
  // Đọc bản local SAU khi ghi server để không đè autosave vừa xảy ra
  const local: any = await get(keyOf(id));
  const meta = { ...(before?.meta || {}), ...(local?.meta || {}), ...patch.meta };
  if (local) {
    const next = { ...local, ...patch.local, meta };
    // Chỉ tiến mốc nếu trước khi ghi, server không có gì mới hơn máy này
    if (afterMs && local.lastSync && toMs(before!.updated_at) <= local.lastSync + 1) {
      next.updatedAt = isDirty(local) ? Math.max(local.updatedAt, afterMs + 1) : afterMs;
      next.lastSync = afterMs;
    }
    await set(keyOf(id), next);
  }
  return meta;
}
