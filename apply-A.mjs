// Chạy tại thư mục gốc repo:  node apply-A.mjs   (sau đợt 1 và bản vá sync)
// Cần có src/db/resolveTeacher.ts. Vá tất cả hoặc không vá gì.
import fs from "node:fs";

const norm = (s) => s.trim().replace(/\s+/g, " ");
const NOT_REMOVED = `.is("removed_at", null)`;
const OLD_SELECT = `"id, status, meta, indicators, created_at, updated_at, observation_date, admin_summary_vn"`;
const after = (from, add, o = {}) => ({ from, add, ...o });
const swap = (from, text, o = {}) => ({ from, text, ...o });

const FILES = {
"src/App.tsx": [
  after(`id: newObsId,
trainer_id: currentUser.id,
teacher_id: finalTeacherId,`, `grapeseed_id: meta.grapeseed_id ?? null,`),
  after(`.select("id,grapeseed_id, name, email, school_name, campus, worksheet_url")
.eq("trainer_id", user!.id)`, NOT_REMOVED),
  after(`.eq("email", teacherEmail.trim().toLowerCase())`, NOT_REMOVED),
],
"src/db/observations.ts": [
  swap(`.select("id, trainer_id, teacher_id, status, performance_rating, meta, indicators, updated_at, admin_summary_vn")`,
    `.select("id, trainer_id, teacher_id, grapeseed_id, status, performance_rating, meta, indicators, updated_at, admin_summary_vn")`),
  after(`teacher_id: row.teacher_id,`, `grapeseed_id: row.grapeseed_id,`),
],
"src/DashboardShell.tsx": [
  swap(`.select("name, school_name, campus, tags, needs_review, latest_performance, grapeseed_id")
.eq("trainer_id", user.id);`, `.select("name, school_name, campus, tags, needs_review, latest_performance, grapeseed_id")
.eq("trainer_id", user.id)
.is("removed_at", null);`, { count: 2 }),
  swap(`.order("name");
if (!tError) {`, `.is("removed_at", null)
.order("name");
if (!tError) {`),
  after(`id: dbRow.id,
meta: dbRow.meta ?? {},`, `teacher_id: dbRow.teacher_id,
grapeseed_id: dbRow.grapeseed_id,`),
  after(`id: row.id,
meta: row.meta || {},`, `teacher_id: row.teacher_id,
grapeseed_id: row.grapeseed_id,`),
  swap(`const finalTeacherId =`, `let finalTeacherId =`),
  swap(`const finalGsId =`, `let finalGsId =`),
  swap(`const payload = {
id: localData.id,
trainer_id: user.id,`, `// Giáo viên tạo khi offline: đổi sang ID thật trước khi đẩy lên
if (String(finalTeacherId).startsWith("temp-teacher-")) {
  const teacher = await resolveTempTeacher(user.id, safeMeta);
  finalTeacherId = teacher.id;
  finalGsId = finalGsId || teacher.grapeseed_id || null;
}
const payload = {
  id: localData.id,
  trainer_id: user.id,`),
],
"src/TeachersScreen.tsx": [
  after(`last_visit?: string | null;`, `removed_at?: string | null;`),
  swap(`<button type="button" className="btn btn-ghost btn-danger" onClick={() => onDelete(row)}>Delete</button>`,
    `<button type="button" className="btn btn-ghost btn-danger" onClick={() => onDelete(row)}>{row.removed_at ? "Khôi phục" : "Ẩn"}</button>`),
  after(`.eq("email", form.email.trim().toLowerCase())`, NOT_REMOVED),
  after(`const [refreshKey, setRefreshKey] = useState(0);`, `const [showRemoved, setShowRemoved] = useState(false);`),
  swap(`.delete()
.eq("id", teacherId)`, `.update({ removed_at: new Date().toISOString() })
.eq("id", teacherId)`),
  swap("if (!window.confirm(`Delete ${selectedTeacherIds.size} selected teacher(s)? This cannot be undone.`)) return;",
    "if (!window.confirm(`Ẩn ${selectedTeacherIds.size} giáo viên đã chọn? Có thể khôi phục sau.`)) return;"),
  swap(`.delete()
.in("id", ids)`, `.update({ removed_at: new Date().toISOString() })
.in("id", ids)`),
  swap(`if (window.confirm(\`Delete teacher "\${info.row.original.name}"?\`)) {`,
    `if (window.confirm(\`Ẩn giáo viên "\${info.row.original.name}"?\`)) {`),
  swap(`tags,
created_at,
updated_at
\`)`, `tags,
removed_at,
created_at,
updated_at
\`)`),
  swap(`.eq("trainer_id", trainerId) // Ensure we only get our teachers`, `.eq("trainer_id", trainerId) // Ensure we only get our teachers
.filter("removed_at", showRemoved ? "not.is" : "is", null)`),
  swap(`}, [trainerId, refreshKey]);`, `}, [trainerId, refreshKey, showRemoved]);`),
  swap(`const handleDelete = async (row: TeacherRow) => {`, `const handleDelete = async (row: TeacherRow) => {
  const restoring = !!row.removed_at;
  const ok = window.confirm(restoring
    ? \`Khôi phục giáo viên "\${row.name}"?\`
    : \`Ẩn giáo viên "\${row.name}"? Có thể khôi phục sau.\`);
  if (!ok) return;
  const { error } = await supabase
    .from("teachers")
    .update({ removed_at: restoring ? null : new Date().toISOString() })
    .eq("id", row.id)
    .eq("trainer_id", trainerId);
  if (error) {
    console.error("[DB] hide teacher error", error);
    alert("Could not update teacher. Please try again.");
    return;
  }
  setRows((prev) => prev.filter((t) => t.id !== row.id));
  if (viewingRow?.id === row.id) {
    setViewingRow(null);
    setShowViewModal(false);
  }
};`, { before: `const submitForm = async (values: TeacherFormState, autoCreateToken?: string) => {` }),
  swap(`<ImportTeachersBtn onUploadComplete={() => setRefreshKey(prev => prev + 1)} />`, `<button
  type="button"
  className="btn btn-ghost"
  onClick={() => { setShowRemoved(v => !v); setFilterStatus('all'); }}
>
  {showRemoved ? "← Danh sách" : "Đã ẩn"}
</button>
<ImportTeachersBtn onUploadComplete={() => setRefreshKey(prev => prev + 1)} />`),
],
"server/syncRoute.js": [
  after(`const touchedTeacherIds = new Set();`, `const failedCampusIds = new Set();`),
  swap(`const classResp = await fetch(classUrl, { headers: getHeaders(token) });
if (!classResp.ok) return;`, `const classResp = await fetch(classUrl, { headers: getHeaders(token) });
if (!classResp.ok) { failedCampusIds.add(targetCampusId); log(\`\${schoolLogPrefix} ❌ Classes failed: \${classResp.status}\`); return; }`),
  after("log(`${schoolLogPrefix} ❌ Error fetching teachers: ${teachersErr.message}`);", `failedCampusIds.add(targetCampusId);`),
  after("log(`${schoolLogPrefix} ❌ Error: ${schoolErr.message}`);", `failedCampusIds.add(targetCampusId);`),
  swap(`.select("id, tags, name, email, school_name")`, `.select("id, tags, name, email, school_name, campus_id, grapeseed_id")`),
  swap(`const validGhosts = ghosts.filter(t => {`, `const validGhosts = ghosts.filter(t => {
  // Không kết luận Inactive khi campus tải lỗi hoặc giáo viên chưa có ID
  if (!t.grapeseed_id || failedCampusIds.has(t.campus_id)) return false;`),
  swap(`.select("id, email, grapeseed_id, tags, campus_id, campus, school_id, name")`,
    `.select("id, email, grapeseed_id, tags, campus_id, campus, school_id, name, removed_at")`),
  swap(`const activeDbTeachers = currentCampusTeachers.filter(t => apiActiveIds.has((t.grapeseed_id || "").toLowerCase()));`,
    `const activeDbTeachers = currentCampusTeachers.filter(t => !t.removed_at && apiActiveIds.has((t.grapeseed_id || "").toLowerCase()));`),
  swap(`const inactiveDbTeachers = currentCampusTeachers.filter(t => !apiActiveIds.has((t.grapeseed_id || "").toLowerCase()));`,
    `const inactiveDbTeachers = currentCampusTeachers.filter(t => !t.removed_at && !apiActiveIds.has((t.grapeseed_id || "").toLowerCase()));`),
],
};

const errors = [], results = [];
if (!fs.existsSync("src/db/resolveTeacher.ts")) errors.push("Thiếu src/db/resolveTeacher.ts");

for (const [file, edits] of Object.entries(FILES)) {
  const original = fs.readFileSync(file, "utf8");
  if (/removed_at|failedCampusIds|resolveTempTeacher|grapeseed_id: meta\.grapeseed_id/.test(original) ||
      (file === "src/db/observations.ts" && original.includes("grapeseed_id: row.grapeseed_id"))) {
    errors.push(file + ": đã vá rồi"); continue;
  }
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  const lines = original.split(/\r?\n/);
  const find = (block, start = 0) => {
    const want = block.split("\n").map(norm).filter(Boolean);
    const idx = lines.map((l, i) => [norm(l), i]).filter(([l, i]) => l && i >= start);
    const out = [];
    for (let i = 0; i + want.length <= idx.length; i++)
      if (want.every((w, j) => idx[i + j][0] === w)) out.push([idx[i][1], idx[i + want.length - 1][1]]);
    return out;
  };
  edits.forEach((e, n) => {
    const found = find(e.from);
    const label = `${file} #${n + 1} (${e.from.split("\n")[0]})`;
    if (found.length !== (e.count || 1)) return errors.push(`${label}: khớp ${found.length} chỗ`);
    for (let [a, b] of [...found].reverse()) {
      if (e.before) { const t = find(e.before, b + 1)[0]; if (!t) return errors.push(`${label}: không thấy điểm cuối`); b = t[0] - 1; }
      const indent = lines[e.add ? b : a].match(/^\s*/)[0];
      const block = (e.add ?? e.text).split("\n").map((l) => indent + l);
      if (e.add) lines.splice(b + 1, 0, ...block);
      else lines.splice(a, b - a + 1, ...block);
    }
  });
  let next = lines.join(eol);
  if (file === "src/DashboardShell.tsx") {
    const n = next.split(OLD_SELECT).length - 1;
    if (!n) errors.push(file + ": không thấy câu select observations");
    next = next.split(OLD_SELECT).join(OLD_SELECT.replace("id, status,", "id, teacher_id, grapeseed_id, status,"));
    next = `import { resolveTempTeacher } from "./db/resolveTeacher";${eol}${next}`;
  }
  results.push([file, next]);
}

if (errors.length) { console.error("KHÔNG vá file nào:\n- " + errors.join("\n- ")); process.exit(1); }
for (const [file, next] of results) { fs.writeFileSync(file, next); console.log("Đã vá " + file); }
