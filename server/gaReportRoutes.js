import { pickTerms } from "./glossary.js"
import fs from "node:fs";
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
let REPORT_PROMPT = "";
try {
    REPORT_PROMPT = fs.readFileSync(new URL("./prompts/admin-report.md", import.meta.url), "utf8");
} catch (e) {
    console.error("Không đọc được prompts/admin-report.md:", e.message);
}
const GEMINI_MODEL = process.env.GEMINI_REPORT_MODEL || "gemini-4-hydrogen";
const GEMINI_THINKING = process.env.GEMINI_REPORT_THINKING || "low";
const plain = (s) => String(s || "").trim().replace(/\s+/g, " ").replace(/[.!]+$/, "");
// Ghép 3 trường thành một đoạn tiếng Anh liền, giống cách bạn đưa ví dụ trong playground
function buildInput(item) {
    const next = plain(item.nextSteps).replace(/\s*>\s*/g, " so that ");
    return `Background: ${plain(item.evidence)}. Impact: ${plain(item.impact)}. Next step: ${next}.`;
}
// Chèn từ điển ngay trước mục "# FINAL CHECK" của prompt
function withGlossary(prompt, terms, extra = "") {
    const block = extra + (terms.length
        ? "# TERMINOLOGY (mandatory)\n" + terms.map(t => `- ${t.en} -> ${t.vi}`).join("\n") + "\n\n"
        : "");
    if (!block) return prompt;
    return prompt.includes("# FINAL CHECK")
        ? prompt.replace("# FINAL CHECK", () => block + "# FINAL CHECK")
        : prompt + "\n\n" + block;
}
const cleanText = (s) =>
    String(s || "").replace(/^```[a-z]*\s*|\s*```$/g, "").trim().replace(/^["“]|["”]$/g, "").replace(/^-\s+/, "").trim();
async function mapLimit(list, limit, fn) {
    const out = new Array(list.length);
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(limit, list.length) }, async () => {
        while (i < list.length) { const n = i++; out[n] = await fn(list[n], n); }
    }));
    return out;
}
// async function writeOneWithGemini(system, user) {
//     for (let attempt = 1; ; attempt++) {
//         try {
//             const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
//                 method: "POST",
//                 headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GOOGLE_GENERATIVE_AI_KEY },
//                 signal: AbortSignal.timeout(60000),
//                 body: JSON.stringify({
//                     systemInstruction: { parts: [{ text: system }] },
//                     contents: [{ role: "user", parts: [{ text: user }] }],
//                     generationConfig: { thinkingConfig: { thinkingLevel: GEMINI_THINKING } },
//                 }),
//             });
//             if (!r.ok) throw Object.assign(new Error(`Gemini ${r.status}: ${await r.text()}`), { status: r.status });
//             const data = await r.json();
//             const text = data.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || "").join("");
//             if (!text?.trim()) throw new Error("Gemini trả về rỗng");
//             return cleanText(text);
//         } catch (e) {
//             if (attempt === 2 || ![429, 503].includes(e.status)) throw e;
//             await new Promise(res => setTimeout(res, 5000));
//         }
//     }
// }
// async function writeOneWithGroq(groq, system, user) {
//     const r = await groq.chat.completions.create({
//         model: "openai/gpt-oss-120b", temperature: 0.2,
//         messages: [{ role: "system", content: system }, { role: "user", content: user }],
//     });
//     return cleanText(r.choices[0]?.message?.content || "");
// }
// const REPORT_MODE = process.env.GEMINI_REPORT_MODE || "batch"; // "batch" | "single"
// const BATCH_RULES = `# BATCH OUTPUT (overrides the instruction to return only one comment)
// You will receive several observations, each starting with a line "### <number>".
// Write one Vietnamese comment for EACH observation, independently: never mix information between observations.
// Output exactly: a line "### <number>" followed by that observation's comment, for every observation, in the same order. Nothing else.
// `;
// function parseBatch(text, n) {
//     const parts = String(text).split(/^###\s*(\d+)\s*$/m);
//     const out = new Array(n).fill("");
//     for (let i = 1; i < parts.length; i += 2) {
//         const k = Number(parts[i]) - 1;
//         if (k >= 0 && k < n) out[k] = cleanText(parts[i + 1]);
//     }
//     return out;
// }
// const textOf = (i) => `${i.impact} ${i.nextSteps}`;
// async function writeSingle(groq, item, userTerms) {
//     const input = buildInput(item);
//     const system = withGlossary(REPORT_PROMPT, pickTerms(textOf(item), userTerms));
//     const user = item.previous
//         ? `${input}\n\nPrevious version (rewrite it following the feedback and every rule above):\n${item.previous}\nFeedback: ${item.feedback || "none"}`
//         : input;
//     try {
//         return { text: await writeOneWithGemini(system, user), fb: false };
//     } catch (e) {
//         console.error("Gemini lỗi, chuyển sang Groq:", e.message);
//         return { text: await writeOneWithGroq(groq, system, user), fb: true };
//     }
// }
// // Bỏ cảnh báo lỗi từ khi từ bị trích không có trong đoạn văn
const realIssue = (issue, text) => {
    if (!/sai từ|từ tiếng Việt|tối nghĩa/i.test(issue)) return true;
    const quoted = [...String(issue).matchAll(/["“]([^"“”]+)["”]/g)].map(m => m[1].normalize("NFC").toLowerCase());
    return !quoted.length || quoted.some(q => text.normalize("NFC").toLowerCase().includes(q));
};
//     let usedFallback = false;
//     const texts = new Array(items.length).fill("");
//     const single = async (idx) => {
//         const r = await writeSingle(groq, items[idx], userTerms);
//         texts[idx] = r.text;
//         if (r.fb) usedFallback = true;
//     };
//     const canBatch = REPORT_MODE === "batch" && items.length > 1 && !items.some(i => i.previous);
//     if (canBatch) {
//         try {
//             const terms = pickTerms(items.map(textOf).join(" . "), userTerms);
//             const system = withGlossary(REPORT_PROMPT, terms, BATCH_RULES);
//             const user = items.map((it, n) => `### ${n + 1}\n${buildInput(it)}`).join("\n\n") +
//                 `\n\n(Reply with one "### <number>" block per observation, exactly as described in BATCH OUTPUT.)`;
//             parseBatch(await writeOneWithGemini(system, user), items.length).forEach((t, n) => { texts[n] = t; });
//         } catch (e) {
//             console.error("Batch lỗi, quay về viết từng điểm:", e.message);
//         }
//     }
//     const missing = texts.map((t, n) => (t ? -1 : n)).filter(n => n >= 0);
//     await mapLimit(missing, 4, single);
//     return { texts, usedFallback };
// }
// ==================== CODE PATCH THAY THẾ ====================
async function callGemini(payload, useFlex = true) {
    const body = {
        ...payload,
        ...(useFlex ? { service_tier: "flex" } : {}),
    };
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GOOGLE_GENERATIVE_AI_KEY },
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify(body),
    });
    if (!r.ok) {
        const errorDetail = await r.text();
        throw Object.assign(new Error(`Gemini ${r.status}: ${errorDetail}`), { status: r.status });
    }
    const data = await r.json();
    const text = data.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || "").join("");
    if (!text?.trim()) throw new Error("Gemini trả về phản hồi rỗng");
    return text;
}
async function callGeminiWithFallback(payload) {
    try {
        // 1. Chạy Flex Tier (tiết kiệm 50% chi phí)
        const text = await callGemini(payload, true);
        return { text, usedFallback: false };
    } catch (err) {
        console.warn("Gemini Flex quá tải hoặc gặp lỗi, tự động fallback sang Standard Tier:", err.message);
        // 2. Tự động fallback sang Standard Tier (loại bỏ service_tier: flex)
        const text = await callGemini(payload, false);
        return { text, usedFallback: true };
    }
}
const textOf = (i) => `${i.impact} ${i.nextSteps}`;
// Chia kiểu mở đầu cho từng đoạn để báo cáo không lặp "Để..."
const OPENINGS = ["situation", "action-then-benefit", "purpose", "action"];
const openingFor = (n) => OPENINGS[n % OPENINGS.length];
async function generateTexts(groq, items, userTerms) {
    let usedFallback = false;
    const texts = new Array(items.length).fill("");
    const terms = pickTerms(items.map(textOf).join(" . "), userTerms);
    const system = withGlossary(REPORT_PROMPT, terms);
    // 1. Gộp toàn bộ 5-6 items gửi qua Gemini Structured Output
    try {
        const batchInput = items.map((it, n) => ({
            id: it.id,
            observation: buildInput(it),
            ...(it.previous ? {} : { opening: openingFor(n) }),
            ...(it.previous ? { previous: it.previous, feedback: it.feedback || "none" } : {})
        }));
        const userPrompt = `Dưới đây là danh sách ${items.length} quan sát cần viết nhận xét tiếng Việt độc lập cho từng mục. Hãy viết nhận xét tương ứng cho mỗi id:\n\n${JSON.stringify(batchInput, null, 2)}`;
        const payload = {
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: "user", parts: [{ text: userPrompt }] }],
            generationConfig: {
                thinkingConfig: { thinkingLevel: GEMINI_THINKING },
                responseMimeType: "application/json",
                responseSchema: {
                    type: "OBJECT",
                    properties: {
                        results: {
                            type: "ARRAY",
                            items: {
                                type: "OBJECT",
                                properties: {
                                    id: { type: "STRING" },
                                    text: { type: "STRING" }
                                },
                                required: ["id", "text"]
                            }
                        }
                    },
                    required: ["results"]
                }
            }
        };
        const res = await callGeminiWithFallback(payload);
        if (res.usedFallback) usedFallback = true;
        const parsed = JSON.parse(res.text);
        const resultsMap = new Map((parsed.results || []).map(r => [r.id, cleanText(r.text)]));
        items.forEach((it, idx) => {
            if (resultsMap.has(it.id)) {
                texts[idx] = resultsMap.get(it.id);
            }
        });
    } catch (err) {
        console.error("Batch Structured Output thất bại, chuyển sang gọi từng item qua Gemini Standard:", err.message);
        usedFallback = true;
    }
    // 2. Dự phòng: Xử lý các item còn sót lại (nếu có) bằng Gemini Standard
    const missing = texts.map((t, n) => (t ? -1 : n)).filter(n => n >= 0);
    if (missing.length > 0) {
        await mapLimit(missing, 4, async (idx) => {
            try {
                const item = items[idx];
                const input = buildInput(item);
                const singleSystem = withGlossary(REPORT_PROMPT, pickTerms(textOf(item), userTerms));
                const user = item.previous
                    ? `${input}\n\nPrevious version (rewrite it following the feedback and every rule above):\n${item.previous}\nFeedback: ${item.feedback || "none"}`
                    : `${input}\n\nopening: ${openingFor(idx)}`;
                const payload = {
                    systemInstruction: { parts: [{ text: singleSystem }] },
                    contents: [{ role: "user", parts: [{ text: user }] }],
                    generationConfig: { thinkingConfig: { thinkingLevel: GEMINI_THINKING } }
                };
                const singleText = await callGemini(payload, false);
                texts[idx] = cleanText(singleText);
            } catch (err) {
                console.error(`Gemini Standard lỗi tại item ${items[idx].id}:`, err.message);
            }
        });
    }
    return { texts, usedFallback };
}
export function registerGaReport(router, groq) {
    router.post("/api/ga-report", async (req, res) => {
        try {
            const items = req.body?.items;
            const userTerms = Array.isArray(req.body.glossary) ? req.body.glossary : [];
            const textOf = (i) => `${i.impact} ${i.nextSteps}`;
            const terms = pickTerms(items.map(textOf).join(" . "), userTerms);
            if (!items?.length) return res.status(400).json({ error: "No items" });
            const gen = await generateTexts(groq, items, userTerms);
            const usedFallback = gen.usedFallback;
            const results = items.map((item, i) => ({ id: item.id, text: gen.texts[i], unclear: "" }));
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
                        { role: "system", content: `So từng "text" tiếng Việt với ghi chú gốc (evidence, impact, nextSteps). Đoạn văn chỉ gồm đề xuất và mục đích của đề xuất. evidence chỉ là bối cảnh: không có trong đoạn văn là ĐÚNG, không báo thiếu. Nếu đoạn văn kể hoặc ám chỉ việc đã xảy ra trong tiết học thì báo "Lộ evidence: ...". Không tính là thêm ý khi: ảnh hưởng dạng vấn đề được viết thành mục đích (để, nhằm, giúp), hoặc câu mở đầu nêu tình huống chung (Khi học sinh...). Chỉ liệt kê: ý bị THÊM, ý bị THIẾU, sai người thực hiện, từ tiếng Việt sai hoặc tối nghĩa. Không viết lại. Trả JSON {"results":[{"id":"","issues":[""]}]}, issues viết tiếng Việt, để [] nếu đạt.` },
                        {
                            role: "user", content: JSON.stringify(cards.filter(c => c.text).map(
                                ({ id, evidence, impact, nextSteps, text }) => ({ id, evidence, impact, nextSteps, text })))
                        },
                    ],
                });
                const found = JSON.parse(check.choices[0]?.message?.content || "{}").results;
                for (const c of cards.filter(c => c.text)) {
                    const r = found?.find(x => x.id === c.id);
                    c.warnings.push(...(r ? (r.issues || []).filter(x => realIssue(x, c.text)) : ["Chưa soát được đoạn này"]));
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
    router.post("/api/ga-clarify", async (req, res) => {
        try {
            const items = req.body?.items;
            if (!items?.length) return res.status(400).json({ error: "No items" });
            if (!REPORT_PROMPT) return res.status(500).json({ error: "Missing admin report prompt" });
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