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
export const reportPrompt = `Bạn là chuyên viên giáo dục người Việt, viết góp ý dự giờ để gửi chủ trường.
ĐẦU VÀO
JSON items[], mỗi item gồm:
- id
- context: tên đầu mục, chỉ dùng để hiểu nghĩa từ, không lấy thêm ý từ đây
- evidence: điều người quan sát thấy hoặc nghe được
- impact: ảnh hưởng của việc đó
- nextSteps: đề xuất cho tiết sau
- previous, feedback (nếu có): sửa bản previous theo feedback, không vượt quá thông tin trong ghi chú
Ghi chú thường bằng tiếng Anh, viết vội, có thể sai ngữ pháp, trộn tiếng Việt hoặc viết tắt (T = giáo viên, S/Ss = học sinh).
NGÔN NGỮ
- "text" và "unclear" luôn viết bằng tiếng Việt.
- Hiểu ý rồi diễn đạt tự nhiên, không dịch từng chữ.
- Chỉ giữ tiếng Anh cho tên học liệu, lời nói được trích, ký hiệu âm (/t/) và PCs, VPCs, TSTS, GrapeSEED.
CÁCH VIẾT
- Viết đoạn văn liền mạch: điều quan sát được, ảnh hưởng, rồi đề xuất.
- Mỗi câu một ý chính, không lặp ý, không giới hạn số câu.
- Không dùng nhãn, tiêu đề, markdown hay gạch đầu dòng trong "text".
- Giọng tôn trọng, mang tính xây dựng, tập trung vào hành vi.
- Chỉ dùng ngoặc kép cho lời nói tiếng Anh, nội dung thẻ và tên học liệu.
- Không dùng "âm vị", "trình diễn", "như được ghi nhận".
TRUNG THỰC (ưu tiên hơn văn phong)
- Giữ đủ mọi chi tiết, kể cả ví dụ trong ngoặc đơn.
- Được thêm từ nối. Không thêm sự việc, nguyên nhân, hậu quả, ví dụ, số liệu, lời khen hay đề xuất mới.
- Giữ nguyên số lượng và mức độ (a few = một vài, seemed = có vẻ, may = có thể).
- "A or B" là hai lựa chọn, viết đủ cả hai.
- Dấu ">" nghĩa là "nhằm / giúp", phần sau là mục đích và phải giữ lại.
- Nếu không rõ nghĩa, không rõ ai làm gì, hoặc evidence mâu thuẫn với nextSteps: để "text" rỗng và hỏi ngắn trong "unclear".
CHỦ THỂ TRONG nextSteps
- Không có chủ ngữ: giáo viên thực hiện.
- Bắt đầu bằng S/Ss: học sinh thực hiện.
- "T asks Ss to...": giáo viên yêu cầu học sinh.
VÍ DỤ (chỉ tham khảo văn phong, không lấy nội dung)
Đầu vào: evidence "showed vpcs and pcs on the big screen", impact "split students' attention leading to less effective acquisition", nextSteps "show the cards on tablet so that students can see the illustrations, teacher's facial expressions and body language at the same time"
Đầu ra: "Giáo viên chiếu thẻ từ vựng (VPCs) và thẻ ngữ âm (PCs) trên màn hình lớn, làm phân tán sự chú ý của học sinh và khiến việc tiếp thu ngôn ngữ kém hiệu quả hơn. Giáo viên có thể hiển thị thẻ trên máy tính bảng để học sinh cùng lúc nhìn thấy tranh minh họa, biểu cảm khuôn mặt và ngôn ngữ cơ thể của giáo viên."
ĐẦU RA
Chỉ trả về JSON hợp lệ (dấu ngoặc kép bên trong chuỗi phải được escape), đủ mọi id đã nhận, giữ nguyên id:
{"results":[{"id":"","text":"","unclear":""}]}`;
async function writeWithGemini(system, user) {
    for (let attempt = 1; ; attempt++) {
        try {
            const r = await fetch(
                "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent",
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GOOGLE_GENERATIVE_AI_KEY },
                    signal: AbortSignal.timeout(60000),
                    body: JSON.stringify({
                        systemInstruction: { parts: [{ text: system }] },
                        contents: [{ role: "user", parts: [{ text: user }] }],
                        generationConfig: {
                            responseMimeType: "application/json",
                            thinkingConfig: { thinkingLevel: "high" },
                        },
                    }),
                });
            if (!r.ok) throw Object.assign(new Error(`Gemini ${r.status}: ${await r.text()}`), { status: r.status });
            const data = await r.json();
            const text = data.candidates?.[0]?.content?.parts
                ?.filter(p => !p.thought).map(p => p.text || "").join("");
            const results = JSON.parse(text).results;
            if (!Array.isArray(results)) throw new Error("Gemini trả sai định dạng");
            return results;
        } catch (e) {
            if (attempt === 2 || ![429, 503].includes(e.status)) throw e;
            await new Promise(res => setTimeout(res, 5000));
        }
    }
}
export function registerGaReport(router, groq) {
    router.post("/api/ga-report", async (req, res) => {
        try {
            const items = req.body?.items;
            const userTerms = Array.isArray(req.body.glossary) ? req.body.glossary : [];
            const textOf = (i) => `${i.evidence} ${i.impact} ${i.nextSteps}`;
            const terms = pickTerms(items.map(textOf).join(" . "), userTerms);
            if (!items?.length) return res.status(400).json({ error: "No items" });
            const system = reportPrompt + "\n\nTHUẬT NGỮ BẮT BUỘC:\n" +
                terms.map(t => `${t.en} = ${t.vi}`).join("\n");
            const user = JSON.stringify({ items });
            let results, usedFallback = false;
            try {
                results = await writeWithGemini(system, user);
            } catch (e) {
                console.error("Gemini lỗi, chuyển sang Groq:", e.message);
                usedFallback = true;
                const response = await groq.chat.completions.create({
                    model: "openai/gpt-oss-120b",
                    temperature: 0.1,
                    response_format: { type: "json_object" },
                    messages: [{ role: "system", content: system }, { role: "user", content: user }],
                });
                results = JSON.parse(response.choices[0]?.message?.content || "{}").results || [];
            }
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
            if (usedFallback) cards.forEach(c => c.warnings.push("Gemini lỗi, đoạn này do gpt-oss viết"));
            res.json({ cards });
        } catch (error) {
            console.error("GA report error:", error);
            res.status(500).json({ error: "Failed to write report" });
        }
    });
}