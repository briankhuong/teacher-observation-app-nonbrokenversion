// src/utils/adminReportPdf.ts
// Tạo PDF báo cáo admin ngay trong trình duyệt. pdfmake và font chỉ tải khi bấm nút lần đầu.
import { buildReportDoc, type ReportRow } from "./reportDoc";

export type PdfAttachment = { name: string; contentType: string; contentBytes: string };

const BASE = `${import.meta.env.BASE_URL || "/"}report/`;
const FONT_FILES = ["Carlito-Regular.ttf", "Carlito-Bold.ttf", "NotoSerif-Regular.ttf", "NotoSerif-Bold.ttf"];
const FONTS = {
  Carlito: { normal: "Carlito-Regular.ttf", bold: "Carlito-Bold.ttf", italics: "Carlito-Regular.ttf", bolditalics: "Carlito-Bold.ttf" },
  NotoSerif: { normal: "NotoSerif-Regular.ttf", bold: "NotoSerif-Bold.ttf", italics: "NotoSerif-Regular.ttf", bolditalics: "NotoSerif-Bold.ttf" },
};

type Assets = { vfs: Record<string, string>; images: { bgFirst: string; bgNext: string } };
let assetsPromise: Promise<Assets> | null = null;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { const s = String(r.result); resolve(s.slice(s.indexOf(",") + 1)); };
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

async function fetchBase64(file: string): Promise<string> {
  const resp = await fetch(BASE + file);
  const type = resp.headers.get("content-type") || "";
  // Vite/host có thể trả index.html (200) khi thiếu file, nên phải kiểm tra
  if (!resp.ok || type.includes("text/html")) throw new Error(`Không tìm thấy /report/${file}`);
  return blobToBase64(await resp.blob());
}

async function loadAssets(): Promise<Assets> {
  const [fonts, first, next] = await Promise.all([
    Promise.all(FONT_FILES.map(f => fetchBase64("fonts/" + f))),
    fetchBase64("report-bg-first.png"),
    fetchBase64("report-bg-next.png"),
  ]);
  const vfs: Record<string, string> = {};
  FONT_FILES.forEach((f, i) => { vfs[f] = fonts[i]; });
  return { vfs, images: { bgFirst: "data:image/png;base64," + first, bgNext: "data:image/png;base64," + next } };
}

function getAssets(): Promise<Assets> {
  if (!assetsPromise) assetsPromise = loadAssets().catch(e => { assetsPromise = null; throw e; });
  return assetsPromise;
}

export const slug = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export async function createAdminReportPdf(args: {
  rows: ReportRow[];
  coach: string;
  monthLabel: string; // "Tháng 10/2026"
  fileLabel: string;  // dùng đặt tên file, ví dụ "Peakland_10-2026"
}): Promise<PdfAttachment> {
  const [mod, assets] = await Promise.all([import("pdfmake/build/pdfmake"), getAssets()]);
  const pdfMake: any = (mod as any).default ?? mod;
  pdfMake.vfs = assets.vfs;
  pdfMake.fonts = FONTS;
  const def = buildReportDoc({ rows: args.rows, coach: args.coach, monthLabel: args.monthLabel, images: assets.images });

  const base64 = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Tạo PDF quá lâu (60s)")), 60000);
    try {
      pdfMake.createPdf(def).getBase64((b64: string) => { clearTimeout(timer); resolve(b64); });
    } catch (e) { clearTimeout(timer); reject(e); }
  });
  return { name: `Bao-cao-ho-tro_${slug(args.fileLabel)}.pdf`, contentType: "application/pdf", contentBytes: base64 };
}
