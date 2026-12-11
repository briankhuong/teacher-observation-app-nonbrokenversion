// src/utils/reportDoc.ts
// Hàm thuần: dữ liệu -> định nghĩa tài liệu pdfmake (dùng được ở Node và trình duyệt).
export const TYPE_VI: Record<string, string> = {
  Visit: "Dự giờ",
  LVA: "Phân tích video lớp học",
  Training: "Tập huấn",
};

export type ReportRow = {
  school: string;
  campus: string;
  teacher: string;
  type: string;   // Visit | LVA | Training
  date: string;   // YYYY-MM-DD
  text: string;   // nhận xét admin, các ý cách nhau bằng dòng trống hoặc bắt đầu bằng "- "
};

const PURPLE = "#9065C8";
const GREEN = "#92D050";
const PAGE = { w: 595.28, h: 841.89 };
const MARGINS: [number, number, number, number] = [141.75, 127.6, 70.9, 85.05]; // trái, trên, phải, dưới (theo mẫu Word)

const byKey = (a: unknown, b: unknown) => String(a).localeCompare(String(b), "vi");

function ddmm(iso: string) {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? `${m[2]}/${m[1]}` : "";
}

export function buildReportDoc(args: {
  rows: ReportRow[];
  coach: string;
  monthLabel: string;
  images: Record<string, string>; // { bgFirst, bgNext } dạng data URL
}): any {
  const { rows, coach, monthLabel, images } = args;
  const sorted = [...rows].sort((a, b) =>
    byKey(a.school, b.school) || byKey(a.campus, b.campus) ||
    byKey(a.teacher, b.teacher) || byKey(a.date, b.date));

  const schools = [...new Set(sorted.map(r => r.school))];
  const multi = schools.length > 1;
  const types = [...new Set(sorted.map(r => r.type))].map(t => TYPE_VI[t] || t);
  const perTeacher = new Map<string, number>();
  for (const r of sorted) {
    const k = `${r.school}|${r.campus}|${r.teacher}`;
    perTeacher.set(k, (perTeacher.get(k) || 0) + 1);
  }
  const showSub = (r: ReportRow) =>
    types.length > 1 || (perTeacher.get(`${r.school}|${r.campus}|${r.teacher}`) || 0) > 1;

  const th = (text: string) => ({ text, bold: true, fontSize: 14, color: "#FFFFFF", font: "NotoSerif", fillColor: PURPLE });
  const head = [...(multi ? [th("Trường")] : []), th("Cơ sở"), th("Giáo viên"), th("Nhận xét")];

  const commentCell = (text: string) => {
    // tách theo dòng trống, và theo từng dòng bắt đầu bằng "- "
    const paras = String(text || "").split(/\n\s*\n|\n(?=\s*-\s)/).map(p => p.trim()).filter(Boolean);
    return { stack: paras.map((p, i) => ({ text: p, margin: [0, 0, 0, i === paras.length - 1 ? 0 : 7] })) };
  };
  const teacherCell = (r: ReportRow) => ({
    stack: [
      { text: r.teacher },
      ...(showSub(r)
        ? [{ text: `${TYPE_VI[r.type] || r.type}${r.date ? " · " + ddmm(r.date) : ""}`, fontSize: 9, color: "#555555", margin: [0, 2, 0, 0] }]
        : []),
    ],
  });

  const body: any[][] = [head];
  for (const school of schools) {
    const sRows = sorted.filter(r => r.school === school);
    const campuses = [...new Set(sRows.map(r => r.campus))];
    let firstOfSchool = true;
    for (const campus of campuses) {
      const cRows = sRows.filter(r => r.campus === campus);
      cRows.forEach((r, i) => {
        const cells: any[] = [];
        if (multi) cells.push(firstOfSchool ? { text: school, rowSpan: sRows.length } : {});
        cells.push(i === 0 ? { text: campus, rowSpan: cRows.length } : {});
        cells.push(teacherCell(r));
        cells.push(commentCell(r.text));
        body.push(cells);
        firstOfSchool = false;
      });
    }
  }

  // pdfmake cộng lề trong ô (5+5) vào độ rộng cột, nên trừ ra để bảng đúng khổ như mẫu
  const outer = multi ? [68, 66, 78, 208.5] : [63.55, 77.95, 279];
  const widths = outer.map(w => w - 10);
  const header = [
    ...(multi ? [] : [`Trường: ${schools[0]}`]),
    `Thời gian: ${monthLabel}`,
    `Hình thức hỗ trợ: ${types.join(", ")}`,
    `Coach: ${coach}`,
  ];

  return {
    pageSize: "A4",
    pageMargins: MARGINS,
    images,
    defaultStyle: { font: "Carlito", fontSize: 11, lineHeight: 1.1 },
    background: (page: number) => ({
      image: page === 1 ? "bgFirst" : "bgNext", width: PAGE.w, height: PAGE.h, absolutePosition: { x: 0, y: 0 },
    }),
    footer: () => ({
      text: "© 2020 GrapeSEED Media Limited. All rights reserved.",
      alignment: "center", fontSize: 8, color: "#555555", margin: [MARGINS[0], 58, MARGINS[2], 0],
    }),
    content: [
      { text: "Báo cáo hỗ trợ giáo viên", font: "NotoSerif", fontSize: 30, color: GREEN, margin: [0, 16, 0, 22] },
      { stack: header.map(t => ({ text: t, fontSize: 10 })), margin: [0, 0, 0, 14] },
      {
        table: { headerRows: 0, widths, body },
        layout: {
          hLineWidth: () => 0.75, vLineWidth: () => 0.75,
          hLineColor: () => "#000000", vLineColor: () => "#000000",
          paddingLeft: () => 5, paddingRight: () => 5, paddingTop: () => 3, paddingBottom: () => 3,
        },
      },
    ],
  };
}
