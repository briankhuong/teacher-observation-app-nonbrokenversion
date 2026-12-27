// src/components/LvaBadge.tsx
import React, { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../auth/AuthContext';

// Number of teachers whose lesson video is overdue or due today
export const LvaBadge: React.FC = () => {
  const { user } = useAuth();
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!user?.id) { setCount(0); return; }
    const load = async () => {
      const { data, error } = await supabase
        .from('outreach_recipients')
        .select('teacher_id, teacher_name, deadline_override, email:outreach_emails!inner(school_name, deadline, sent_at), plan:support_plans(status)')
        .is('received_at', null);
      if (error) return;
      const d = new Date();
      const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const due = (data || []).filter((r: any) =>
        r.email.sent_at && r.plan &&
        !['cancelled', 'completed', 'complete'].includes(r.plan.status) &&
        (r.deadline_override || r.email.deadline) <= today);
      setCount(new Set(due.map((r: any) => `${r.email.school_name}|${r.teacher_id || r.teacher_name}|${r.deadline_override || r.email.deadline}`)).size);
    };
    load();
    window.addEventListener('focus', load);
    window.addEventListener('lva-changed', load);
    return () => {
      window.removeEventListener('focus', load);
      window.removeEventListener('lva-changed', load);
    };
  }, [user?.id]);

  if (!count) return null;
  return (
    <span
      title={`${count} lesson video(s) overdue or due today`}
      style={{ display: 'inline-block', marginLeft: 6, minWidth: 18, padding: '0 5px', borderRadius: 9, background: '#dc2626', color: '#fff', fontSize: 11, fontWeight: 700, lineHeight: '18px', textAlign: 'center' }}
    >
      {count}
    </span>
  );
};
