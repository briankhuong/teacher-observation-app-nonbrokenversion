const DEFAULT_GLOSSARY = [
    ["unit", "học phần"], ["demonstrate", "làm mẫu / hướng dẫn"], ["text", "chữ"],
    ["decode", "đánh vần"], ["assemble", "ghép âm"], ["assembly", "hoạt động ghép âm"],
    ["sound", "âm"], ["letter sound", "âm của chữ cái"], ["phonogram", "ngữ âm"],
    ["multi-letter phonogram", "thẻ đa ngữ âm"], ["air-writing", "hoạt động viết trên không"],
    ["LVA", "phân tích video lớp học"], ["lesson video analysis", "phân tích video lớp học"],
    ["classroom management", "kỹ năng quản lý lớp học"],
    ["input", "nạp kiến thức đầu vào (input)"], ["exposure", "tiếp xúc (exposure)"],
    ["TSTS", "mô hình TSTS"], ["whole-class reading", "đọc đồng thanh"],
    ["read from memory", "đọc vẹt / đọc thuộc lòng"], ["cover text", "che phần chữ"],
    ["VPC", "thẻ từ vựng (VPCs)"], ["PC", "thẻ ngữ âm (PCs)"], ["poem", "bài thơ"],
    ["chant", "bài vè"], ["song", "bài hát"], ["big book", "cuốn sách lớn"],
    ["reader", "sách đọc"], ["let's start reading", "bài đọc câu (Let's start reading)"],
    ["component", "học liệu"], ["material", "học liệu"], ["teaching material", "học liệu"],
    ["illustration", "tranh minh họa"], ["facial expression", "biểu cảm khuôn mặt"],
    ["body language", "ngôn ngữ cơ thể"], ["acquisition", "tiếp thu ngôn ngữ"],
    ["tablet", "máy tính bảng"], ["teacher", "giáo viên"], ["student", "học sinh"], ["split attention", "phân tán sự chú ý"],
];
const clean = (s) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 80);
export function pickTerms(source, userTerms = []) {
    const map = new Map(DEFAULT_GLOSSARY.map(([en, vi]) => [en.toLowerCase(), vi]));
    for (const t of userTerms.slice(0, 200)) {
        const en = clean(t.en).toLowerCase(), vi = clean(t.vi);
        if (en && vi) map.set(en, vi); // từ của người dùng được ưu tiên
    }
    let rest = source;
    const found = [];
    // cụm dài khớp trước
    for (const [en, vi] of [...map].sort((a, b) => b[0].length - a[0].length)) {
        const esc = en.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const re = new RegExp(`(?<![\\p{L}\\p{N}])${esc}s?(?![\\p{L}\\p{N}])`, "giu");
        const next = rest.replace(re, " ");
        if (next !== rest) { found.push({ en, vi }); rest = next; }
    }
    return found;
}