import { pickTerms } from "./glossary.js"
// Đặt cạnh file route AI hiện tại
const BRACKET = /\[[^\[\]]*\]/g;
const TOKEN = /⟦B\d+⟧/g;
const mask = (text) => { let i = 0; return text.replace(BRACKET, () => `⟦B${i++}⟧`); };
// Trả về null nếu AI làm mất, lặp hoặc đổi thứ tự token
function restore(output, original) {
    if (typeof output !== "string") return null;
    const saved = original.match(BRACKET) || [];
    const expected = saved.map((_, i) => `⟦B${i}⟧`).join();
    if ((output.match(TOKEN) || []).join() !== expected) return null;
    let i = 0;
    return output.replace(TOKEN, () => saved[i++]);
}
// Che ngoặc trước khi gửi AI, trả lại nguyên văn sau đó
export function protectBrackets(req, res, next) {
    const { text, items } = req.body || {};
    const originals = new Map((items || []).map(i => [i.id, i.text]));
    if (typeof text === "string") req.body.text = mask(text);
    if (items) req.body.items = items.map(i => ({ ...i, text: mask(i.text) }));
    const fixTone = (r, orig) => {
        if (!r?.changed) return r;
        const revised = restore(r.revised, orig);
        return revised === null ? { changed: false } : { ...r, revised };
    };
    const send = res.json.bind(res);
    res.json = (body) => {
        if (res.statusCode >= 400) return send(body);
        if (!items) {
            if ("polished" in body) return send({ polished: restore(body.polished, text) ?? text });
            return send(fixTone(body, text));
        }
        return send(Object.fromEntries(Object.entries(body)
            .filter(([id]) => originals.has(id))
            .map(([id, v]) => [id, typeof v === "string"
                ? restore(v, originals.get(id)) ?? originals.get(id)
                : fixTone(v, originals.get(id))])));
    };
    next();
}
const reportPrompt = `Bạn là chuyên viên giáo dục người Việt, viết góp ý dự giờ để gửi chủ trường.
ĐẦU VÀO
JSON items[], mỗi item gồm:
- id
- context: tên đầu mục, chỉ dùng để hiểu nghĩa từ, không đưa thêm ý từ đây vào bài
- evidence: điều người quan sát thấy hoặc nghe được
- impact: ảnh hưởng của việc đó
- nextSteps: đề xuất cho tiết sau
Ghi chú thường bằng tiếng Anh, viết vội, có thể sai ngữ pháp, trộn tiếng Việt hoặc viết tắt (T = giáo viên, S/Ss = học sinh).
NGÔN NGỮ
- "text" và "unclear" LUÔN viết bằng tiếng Việt, kể cả khi đầu vào hoàn toàn bằng tiếng Anh.
- Hiểu ý rồi diễn đạt theo cách nói tự nhiên của người Việt, KHÔNG dịch từng chữ.
- Chỉ giữ tiếng Anh cho tên học liệu, lời học sinh hoặc giáo viên nói, ký hiệu âm (/t/) và chữ viết tắt PCs, VPCs, TSTS.
- Giữ ĐỦ mọi chi tiết, kể cả phần trong ngoặc đơn và ví dụ. Không giới hạn số câu, tách câu cho dễ đọc, không đắp thêm.
- Dấu ">" nghĩa là "nhằm / giúp": phần sau là mục đích của đề xuất, phải giữ lại.
- Nếu item có "feedback", sửa bản "previous" theo góp ý đó, nhưng vẫn không vượt quá thông tin trong ghi chú.
- Không dùng nhãn như "Bằng chứng:", "Tác động:", "Các bước tiếp theo:".
- Không dùng markdown, gạch đầu dòng hay tiêu đề trong "text".
- Giọng tôn trọng, mang tính xây dựng, tập trung vào hành vi, không phán xét con người.
- Đề xuất dùng "Giáo viên có thể..." hoặc "Giáo viên nên...".
- Thay đổi cách mở câu giữa các đoạn.
- Teacher = giáo viên, students = học sinh.
- Không dùng "âm vị", "trình diễn", "như được ghi nhận".
- Tên học liệu viết hoa: thêm "học liệu" phía trước, ví dụ học liệu "The Beehive".
- Chỉ dùng ngoặc kép cho lời nói tiếng Anh, nội dung thẻ và tên học liệu.
TRUNG THỰC (ưu tiên cao hơn văn phong)
- Chỉ dùng thông tin của chính item đó, không trộn giữa các item.
- Được thêm từ nối và chủ ngữ "giáo viên" cho đề xuất. Không thêm sự việc, nguyên nhân, ví dụ, số liệu, lời khen hay đề xuất mới.
- Giữ nguyên số lượng và mức độ ("a few" = một vài, "seemed" = có vẻ, "may" = có thể, "sometimes" = đôi lúc).
- Không đổi người thực hiện hành động trong evidence và impact.
- Nếu không rõ nghĩa hoặc không rõ ai làm gì, để "text" rỗng và ghi một câu hỏi ngắn vào "unclear". Không đoán.
THUẬT NGỮ
Unit = học phần; sound = âm (không dùng "âm vị"); letter sound = âm của chữ cái; phonogram = ngữ âm; PCs = thẻ ngữ âm (PCs); VPCs = thẻ từ vựng (VPCs); materials/component = học liệu; Big book = cuốn sách lớn; Reader = sách đọc; poem = bài thơ; chant = bài vè; decode = đánh vần; classroom management = quản lý lớp học; model/demonstrate = làm mẫu.
VÍ DỤ (chỉ tham khảo văn phong, không lấy nội dung)
Đầu vào: evidence "T speak very fast", impact "Ss can't follow", nextSteps "slow down"
Đầu ra: "Giáo viên nói rất nhanh nên học sinh chưa theo kịp. Giáo viên có thể giảm tốc độ nói."
CÁCH VIẾT
Mỗi câu một ý chính. Không lặp ý. 'A or B' phải viết thành hai lựa chọn đầy đủ.
ĐẦU RA
Chỉ trả về JSON, đủ mọi id đã nhận, giữ nguyên id:
{"results":[{"id":"","text":"","unclear":""}]}`;
export function registerGaReport(router, groq) {
    router.post("/api/ga-report", async (req, res) => {
        try {
            const items = req.body?.items;
            const userTerms = Array.isArray(req.body.glossary) ? req.body.glossary : [];
            const textOf = (i) => `${i.evidence} ${i.impact} ${i.nextSteps}`;
            const terms = pickTerms(items.map(textOf).join(" . "), userTerms);
            if (!items?.length) return res.status(400).json({ error: "No items" });
            const response = await groq.chat.completions.create({
                model: "openai/gpt-oss-120b",
                temperature: 0.1,
                response_format: { type: "json_object" },
                messages: [
                    {
                        role: "system", content: reportPrompt + "\n\nTHUẬT NGỮ BẮT BUỘC:\n" +
                            terms.map(t => `${t.en} = ${t.vi}`).join("\n")
                    },
                    { role: "user", content: JSON.stringify({ items }) },
                ],
            });
            const results = JSON.parse(response.choices[0]?.message?.content || "{}").results || [];
            const cards = items.map(item => {
                const out = results.find(r => r.id === item.id);
                const source = textOf(item);
                const text = out?.unclear ? "" : (out?.text || "").trim();
                const warnings = [];
                if (!text) warnings.push(out?.unclear || "AI không trả kết quả, hãy tự viết");
                else {
                    const added = (text.match(/\d+/g) || []).filter(n => !source.includes(n));
                    if (added.length) warnings.push(`Số không có trong ghi chú: ${added.join(", ")}`);
                    for (const t of pickTerms(source, userTerms))
                        if (!t.vi.split(" / ").some(v => text.toLowerCase().includes(v.toLowerCase())))
                            warnings.push(`Kiểm tra thuật ngữ "${t.vi}"`);
                    if (/âm vị|trình diễn|như được ghi nhận/i.test(text)) warnings.push("Có từ không được dùng");
                }
                return { ...item, text, warnings };
            });
            try {
                const check = await groq.chat.completions.create({
                    model: "openai/gpt-oss-120b",
                    temperature: 0,
                    response_format: { type: "json_object" },
                    messages: [
                        { role: "system", content: `So từng "text" tiếng Việt với ghi chú gốc (evidence, impact, nextSteps). Chỉ liệt kê: ý bị THÊM, ý bị THIẾU, sai người thực hiện, từ tiếng Việt sai hoặc tối nghĩa. Không viết lại. Trả JSON {"results":[{"id":"","issues":[""]}]}, issues viết tiếng Việt, để [] nếu đạt.` },
                        {
                            role: "user", content: JSON.stringify(cards.filter(c => c.text).map(
                                ({ id, evidence, impact, nextSteps, text }) => ({ id, evidence, impact, nextSteps, text })))
                        },
                    ],
                });
                const found = JSON.parse(check.choices[0]?.message?.content || "{}").results;
                for (const c of cards.filter(c => c.text)) {
                    const r = found?.find(x => x.id === c.id);
                    c.warnings.push(...(r ? r.issues || [] : ["Chưa soát được đoạn này"]));
                }
            } catch (e) {
                console.error("Review error:", e);
                cards.forEach(c => c.warnings.push("Chưa soát được đoạn này"));
            }
            res.json({ cards });
        } catch (error) {
            console.error("GA report error:", error);
            res.status(500).json({ error: "Failed to write report" });
        }
    });
}