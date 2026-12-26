// src/db/resolveTeacher.ts
// Đổi ID tạm "temp-teacher-..." (tạo khi offline) thành giáo viên thật của trainer
import { supabase } from "../supabaseClient";

export async function resolveTempTeacher(trainerId: string, meta: any) {
  const name = String(meta.teacherName || "").trim();
  const { data: found, error } = await supabase
    .from("teachers")
    .select("id, grapeseed_id")
    .eq("trainer_id", trainerId)
    .eq("name", name)
    .eq("school_name", meta.schoolName)
    .eq("campus", meta.campus)
    .is("removed_at", null)
    .limit(1);
  if (error) throw error;
  if (found?.[0]) return found[0];

  const { data, error: insertError } = await supabase
    .from("teachers")
    .insert({
      trainer_id: trainerId,
      name,
      school_name: meta.schoolName,
      campus: meta.campus,
      worksheet_url: meta.teacherWorkbookUrl || null,
      needs_review: true,
    })
    .select("id, grapeseed_id")
    .single();
  if (insertError) throw insertError;
  return data;
}
