// src/utils/adminOpening.ts : đoạn mở đầu báo cáo admin, ghép bằng code, không dùng AI
export type OpeningInput = {
    title: "cô" | "thầy";
    name: string;
    unit: string;
    level: string;          // "rất hiệu quả", "hiệu quả"...
    strengths: string[];    // cụm từ không có chủ ngữ, ví dụ "dạy các học liệu chính xác"
};
const START = "Nhìn chung, ";
const CLOSING = /^Dưới đây là \d+ gợi ý/;
const isPoint = (p: string) => p.startsWith("- ");
const split = (box: string | null | undefined) =>
    (box || "").split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
const clean = (s: string) => s.trim().replace(/[.\s]+$/, "");

export function buildOpening({ title, name, unit, level, strengths }: OpeningInput): string {
    const list = strengths.map(clean).filter(Boolean);
    const T = title === "cô" ? "Cô" : "Thầy";
    const unitNo = unit.trim().replace(/^u(nit)?\s*/i, "");
    const first = `${START}lớp${unitNo ? ` U${unitNo}` : ""} của ${title} ${name.trim()} diễn ra ${level}.`;
    // từ 3 ý trở lên thì gộp 2 ý đầu vào một câu
    const head = list.length >= 3 ? [`${list[0]}, đồng thời ${list[1]}`] : list.slice(0, 1);
    const rest = list.slice(list.length >= 3 ? 2 : 1);
    const leads = rest.length === 1
        ? [`Bên cạnh đó, ${title} `]
        : [`${T} cũng `, `Bên cạnh đó, ${title} `, `Ngoài ra, ${title} `];
    return [
        first,
        ...head.map(h => `${T} ${h}.`),
        ...rest.map((r, i) => `${leads[i] ?? `${T} còn `}${r}.`),
    ].join(" ");
}

// Cập nhật câu "Dưới đây là N gợi ý..." theo số đoạn gợi ý đang có
export function syncCount(box: string): string {
    const parts = split(box);
    const n = parts.filter(isPoint).length;
    const at = parts.findIndex(p => CLOSING.test(p));
    const open = parts.findIndex(p => p.startsWith(START));
    if (at < 0 && open < 0) return box;
    if (at >= 0) {
        if (n) parts[at] = parts[at].replace(/\d+/, String(n));
        else parts.splice(at, 1);
    } else if (n) {
        parts.splice(open + 1, 0, `Dưới đây là ${n} gợi ý nhỏ giúp lớp học hiệu quả hơn nữa.`);
    }
    return parts.join("\n\n");
}

// Đặt mở đầu lên đầu báo cáo, thay mở đầu cũ nếu có
export function applyOpening(box: string | null | undefined, opening: string): string {
    const rest = split(box).filter(p => !p.startsWith(START) && !CLOSING.test(p));
    return syncCount([opening, ...rest].join("\n\n"));
}
