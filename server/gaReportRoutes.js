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
                            thinkingConfig: { thinkingLevel: "low" },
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
const clarifyPrompt = `You clean up classroom-observation notes BEFORE they are turned into a report.
Input: items[] with id, context, evidence, impact, nextSteps (hurried, abbreviated notes).
For each item return the three fields rewritten as clear, complete sentences.
RULES:
- Change as little as possible: fix grammar, expand abbreviations (T = the teacher, S/Ss = students) and make the subject of every action explicit. A nextSteps with no subject means the teacher does it.
- Keep the same language as the input. Keep every number, frequency word (a few, sometimes, often), hedge (seemed, may) and example exactly.
- Never add facts, causes, consequences or advice that are not in the input. Keep ">" purpose clauses as "so that" or "in order to".
- context is only for understanding terms. Do not copy ideas from it.
- If something is ambiguous (who did what, evidence contradicts nextSteps, unclear reference), keep the original wording and add a short question to "questions".
Return ONLY JSON: {"results":[{"id":"","evidence":"","impact":"","nextSteps":"","questions":[""]}]}`;
const prepPrompt = `You prepare classroom-observation notes to be shared with the teacher.
Input: items[] with id, context, evidence, impact, nextSteps. Notes are hurried, may mix languages and abbreviations (T = the teacher, S/Ss = students). nextSteps may contain ">" followed by the benefit of making that change.
For each item return:
- evidence, impact, nextSteps: the same content rewritten as clear, complete English sentences in a neutral third-person voice. Make the subject of every action explicit; a nextSteps with no subject means the teacher does it. Turn a ">" clause into "so that ...". Keep numbers, frequency words (a few, sometimes), hedges (seemed, may) and examples exactly.
- teacherText: ONE short paragraph addressed to the teacher as "you". Warm, respectful, specific, phrased as a suggestion ("You could...", "It may help to..."). It contains ONLY the next steps and, if and only if the notes contain a ">" benefit, that benefit. Do not restate what went wrong. If there is no ">" benefit, do not invent one.
- If an item has "previous" and "feedback", rewrite teacherText starting from "previous", following the feedback, and obey every rule above.
RULES:
- Never add facts, causes, benefits, examples or numbers that are not in the input. context is only for understanding terms.
- Keep "A or B" as two options. If something is ambiguous (who does what, evidence contradicts nextSteps), keep the original wording and add a short question to "questions".
EXAMPLE (style only): nextSteps "ask first, give ss time to think, then call on ss > ss more confident" -> teacherText "You could ask the question first, give students a moment to think, and then call on someone to answer. This can help students feel more confident when they respond."
Return ONLY JSON: {"results":[{"id":"","evidence":"","impact":"","nextSteps":"","teacherText":"","questions":[""]}]}`;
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
    router.post("/api/ga-clarify", async (req, res) => {
        try {
            const items = req.body?.items;
            if (!items?.length) return res.status(400).json({ error: "No items" });
            const response = await groq.chat.completions.create({
                model: "openai/gpt-oss-120b",
                temperature: 0.1,
                response_format: { type: "json_object" },
                messages: [
                    { role: "system", content: clarifyPrompt },
                    {
                        role: "user", content: JSON.stringify({
                            items: items.map(
                                ({ id, context, evidence, impact, nextSteps }) => ({ id, context, evidence, impact, nextSteps }))
                        })
                    },
                ],
            });
            const results = JSON.parse(response.choices[0]?.message?.content || "{}").results || [];
            const clarified = items.map(item => {
                const r = results.find(x => x.id === item.id);
                const original = { evidence: item.evidence, impact: item.impact, nextSteps: item.nextSteps };
                if (!r) return { ...item, original, questions: [], warnings: ["AI không xử lý được mục này, giữ ghi chú gốc"] };
                const fields = {
                    evidence: r.evidence || item.evidence,
                    impact: r.impact || item.impact,
                    nextSteps: r.nextSteps || item.nextSteps,
                };
                const src = `${item.evidence} ${item.impact} ${item.nextSteps}`;
                const added = (`${fields.evidence} ${fields.impact} ${fields.nextSteps}`.match(/\d+/g) || [])
                    .filter(n => !src.includes(n));
                return {
                    ...item, ...fields, original,
                    questions: Array.isArray(r.questions) ? r.questions.filter(Boolean) : [],
                    warnings: added.length ? [`Có số không nằm trong ghi chú: ${added.join(", ")}`] : [],
                };
            });
            res.json({ items: clarified });
        } catch (error) {
            console.error("GA clarify error:", error);
            res.status(500).json({ error: "Failed to clarify" });
        }
    });
    router.post("/api/teacher-prep", async (req, res) => {
        try {
            const items = req.body?.items;
            if (!items?.length) return res.status(400).json({ error: "No items" });
            const response = await groq.chat.completions.create({
                model: "openai/gpt-oss-120b",
                temperature: 0.1,
                response_format: { type: "json_object" },
                messages: [
                    { role: "system", content: prepPrompt },
                    {
                        role: "user", content: JSON.stringify({
                            items: items.map(
                                ({ id, context, evidence, impact, nextSteps, previous, feedback }) =>
                                    ({ id, context, evidence, impact, nextSteps, previous, feedback }))
                        })
                    },
                ],
            });
            const results = JSON.parse(response.choices[0]?.message?.content || "{}").results || [];
            const out = items.map(item => {
                const r = results.find(x => x.id === item.id);
                const original = { evidence: item.evidence, impact: item.impact, nextSteps: item.nextSteps };
                const warnings = [];
                if (!r) warnings.push("AI không xử lý được mục này, giữ ghi chú gốc");
                const fields = {
                    evidence: r?.evidence || item.evidence,
                    impact: r?.impact || item.impact,
                    nextSteps: r?.nextSteps || item.nextSteps,
                };
                const teacherText = (r?.teacherText || "").trim();
                const src = `${item.evidence} ${item.impact} ${item.nextSteps}`;
                const added = (`${fields.nextSteps} ${teacherText}`.match(/\d+/g) || []).filter(n => !src.includes(n));
                if (added.length) warnings.push(`Có số không nằm trong ghi chú: ${added.join(", ")}`);
                if (!item.nextSteps.includes(">"))
                    warnings.push("Ghi chú không có '>' nên tin nhắn chỉ có đề xuất, không có lợi ích.");
                return {
                    ...item, ...fields, original, teacherText,
                    questions: Array.isArray(r?.questions) ? r.questions.filter(Boolean) : [],
                    warnings,
                };
            });
            res.json({ items: out });
        } catch (error) {
            console.error("Teacher prep error:", error);
            res.status(500).json({ error: "Failed to prepare notes" });
        }
    });
}