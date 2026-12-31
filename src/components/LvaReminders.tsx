// src/components/LvaReminders.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../auth/AuthContext';
import { sendGraphEmail } from '../msal/graphEmail';
import './LvaReminders.css';
type Bucket = 'overdue' | 'today' | 'soon' | 'later';
const LABELS: Record<Bucket, string> = { overdue: 'Overdue', today: 'Due today', soon: 'Due soon', later: 'Later' };
const BUCKETS = Object.keys(LABELS) as Bucket[];
interface Item {
  key: string; sent: string; rows: { id: string; count: number }[];
  name: string; address: string; school: string; due: string; bucket: Bucket;
  cc: string[]; link: string | null; count: number; last: string | null;
}
interface Draft { items: Item[]; subject: string; cc: string }
// One email per school, deadline and portal link
const groupKey = (i: Item) => `${i.school}|${i.due}|${i.link || ''}`;
const groupItems = (list: Item[]) =>
  [...new Set(list.map(groupKey))].map(k => list.filter(i => groupKey(i) === k));
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmt = (s: string) => parse(s).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
// Due soon = no more than 2 working days away
const bucketOf = (due: string): Bucket => {
  const today = ymd(new Date());
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  let workdays = 0;
  for (const d = parse(today); ymd(d) < due && workdays <= 2;) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() % 6 !== 0) workdays++;
  }
  return workdays <= 2 ? 'soon' : 'later';
};
const remindedToday = (i: Item) => !!i.last && ymd(new Date(i.last)) === ymd(new Date());
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const subjectFor = (i: Item) =>
  i.bucket === 'overdue' ? `[GrapeSEED] - Follow-up: Lesson video was due ${fmt(i.due)}`
    : i.bucket === 'today' ? `[GrapeSEED] - Reminder: Lesson video due today (${fmt(i.due)})`
      : `[GrapeSEED] - Reminder: Lesson video due ${fmt(i.due)}`;
const bodyFor = (items: Item[], trainer: string) => {
  const i = items[0];
  const greeting = items.length > 1 ? 'Dear Teachers,' : `Dear ${esc(i.name)},`;
  const intro =
    i.bucket === 'overdue' ? `I have not received your lesson video, which was due on <strong>${fmt(i.due)}</strong>. Please send it as soon as you can, or let me know if you need more time.`
      : i.bucket === 'today' ? `This is a friendly reminder that your lesson video is due <strong>today, ${fmt(i.due)}</strong>.`
        : `This is a friendly reminder that your lesson video is due on <strong>${fmt(i.due)}</strong>.`;
  return `<div style="font-family:'Segoe UI',Arial,sans-serif;font-size:15px;line-height:1.6;color:#374151;max-width:600px">
<p>${greeting}</p><p>${intro}</p>
<p>Please record at least 20 minutes in a single take, and complete the questionnaire on the GrapeSEED portal.</p>
${i.link ? `<p><a href="${esc(i.link)}" style="display:inline-block;background:#059669;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600">Open GrapeSEED Portal</a></p>` : ''}
<p>Thank you.<br>Best regards,<br><strong>${esc(trainer)}</strong></p></div>`;
};
export const LvaReminders: React.FC = () => {
  const { user } = useAuth();
  const trainer = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Trainer';
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Bucket | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [sending, setSending] = useState(false);
  const [extending, setExtending] = useState<{ key: string; date: string } | null>(null);
  const [lastReceived, setLastReceived] = useState<Item | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('outreach_recipients')
      .select('*, email:outreach_emails!inner(*), plan:support_plans(status), teacher:teachers(school:schools(admin_email, am_email))')
      .is('received_at', null);
    if (error) { setError(error.message); return; }
    setError('');
    const map = new Map<string, Item>();
    (data || []).forEach((r: any) => {
      // Skip unsent emails and deleted, cancelled or completed plans
      if (!r.email.sent_at || !r.plan || ['cancelled', 'completed', 'complete'].includes(r.plan.status)) return;
      const due = r.deadline_override || r.email.deadline;
      // Same teacher (not same email address), school and deadline is one item
      const key = `${r.email.school_name}|${r.teacher_id || r.teacher_name}|${due}`;
      const found = map.get(key);
      // CC saved with the original email, plus the school's current principal and AM
      const school = r.teacher?.school;
      const cc = [...new Set([...(r.email.cc || []), school?.admin_email, school?.am_email]
        .flatMap(v => String(v || '').split(/[;,]+/))
        .map(v => v.trim().toLowerCase())
        .filter(Boolean))];
      if (found) {
        found.rows.push({ id: r.id, count: r.reminder_count });
        found.cc = [...new Set([...found.cc, ...cc])];
        found.count = Math.max(found.count, r.reminder_count);
        if ((r.last_reminded_at || '') > (found.last || '')) found.last = r.last_reminded_at;
        if (r.email.sent_at > found.sent && r.email.portal_link) {
          found.link = r.email.portal_link;
          found.sent = r.email.sent_at;
        }
        return;
      }
      map.set(key, {
        key, sent: r.email.sent_at, rows: [{ id: r.id, count: r.reminder_count }],
        name: r.teacher_name, address: r.teacher_email, school: r.email.school_name,
        due, bucket: bucketOf(due), cc, link: r.email.portal_link,
        count: r.reminder_count, last: r.last_reminded_at,
      });
    });
    setItems([...map.values()].sort((a, b) => a.due.localeCompare(b.due) || a.name.localeCompare(b.name)));
    window.dispatchEvent(new Event('lva-changed')); // refreshes the menu badge
  }, []);
  useEffect(() => {
    if (!user?.id) return;
    load();
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [user?.id, load]);
  const update = async (item: Item, values: Record<string, unknown>) => {
    const { error } = await supabase.from('outreach_recipients').update(values).in('id', item.rows.map(r => r.id));
    if (error) alert(`Could not save: ${error.message}`);
    await load();
    return !error;
  };
  const stopTracking = async (item: Item) => {
    if (!window.confirm(`Stop tracking ${item.name} for this email?`)) return;
    const { error } = await supabase.from('outreach_recipients').delete().in('id', item.rows.map(r => r.id));
    if (error) alert(`Could not remove: ${error.message}`);
    await load();
  };
  const isPicked = (i: Item) => picked[i.key] ?? !remindedToday(i);
  const prepare = (chosen: Item[], separately: boolean) => {
    const sets = separately ? chosen.map(i => [i]) : groupItems(chosen);
    setDrafts(sets.map(set => ({ items: set, subject: subjectFor(set[0]), cc: [...new Set(set.flatMap(i => i.cc))].join('; ') })));
  };
  const sendAll = async () => {
    setSending(true);
    let left = drafts;
    try {
      for (const draft of drafts) {
        const cc = draft.cc.split(/[;,]+/).map(s => s.trim()).filter(Boolean);
        await sendGraphEmail([...new Set(draft.items.map(i => i.address))], cc, draft.subject, bodyFor(draft.items, trainer));
        left = left.filter(d => d !== draft); // already sent: never send again on retry
        setDrafts(left);
        const now = new Date().toISOString();
        const results = await Promise.all(draft.items.flatMap(i => i.rows.map(r =>
          supabase.from('outreach_recipients')
            .update({ reminder_count: r.count + 1, last_reminded_at: now })
            .eq('id', r.id))));
        if (results.some(r => r.error)) alert('Email sent, but the reminder could not be logged. Do not send it again.');
      }
      setPicked({});
    } catch (e: any) {
      alert(`Failed to send: ${e.message}. ${left.length} email(s) not sent.`);
    } finally {
      setSending(false);
      load();
    }
  };
  // Thay toàn bộ phần từ "if (error) return" đến "{drafts.length > 0 && (" (không gồm dòng này). Dán đè lên đoạn cũ.
  if (error) return <div className="lva-box">Lesson video reminders could not load: {error}</div>;
  if (items.length === 0 && !lastReceived) return null;
  const inBucket = open ? items.filter(i => i.bucket === open) : items;
  const groups = groupItems(inBucket); // one card per email that would be sent
  const allChosen = inBucket.filter(isPicked);
  const countdown = (due: string) => {
    const n = Math.round((parse(due).getTime() - parse(ymd(new Date())).getTime()) / 86400000);
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    return n > 1 ? `In ${n} days` : `${-n} day${n === -1 ? '' : 's'} late`;
  };
  const first = items.filter(i => i.due === items[0]?.due); // most urgent deadline
  const urgent = first[0]?.bucket === 'overdue' || first[0]?.bucket === 'today';
  const closeMenu = (el: HTMLElement) => el.closest('details.lva-menu')?.removeAttribute('open');
  let headline = 'Nothing waiting';
  if (first.length) {
    const when = first[0].bucket === 'overdue' ? 'overdue' : `due ${countdown(first[0].due).toLowerCase()}`;
    const schools = [...new Set(first.map(i => i.school))];
    const more = items.length - first.length;
    headline = `${first.length} ${when}, ${schools[0]}${schools.length > 1 ? ` +${schools.length - 1} schools` : ''}${more ? ` (${more} more later)` : ''}`;
  }
  return (
    <div className="lva-box">
      <details className="fold" open={urgent || undefined}>
        <summary>
          <strong>Lesson videos</strong>
          <span className={`fold-grow lva-${first[0]?.bucket || 'later'}`}>{headline}</span>
        </summary>
        <div className="fold-body">
          <div className="lva-row">
            {BUCKETS.map(b => {
              const n = items.filter(i => i.bucket === b).length;
              return n > 0 && (
                <button key={b} type="button" className="lva-btn" aria-pressed={open === b}
                  onClick={() => setOpen(open === b ? null : b)}>
                  {LABELS[b]} {n}
                </button>
              );
            })}
            {open && groups.length > 1 && (
              <button type="button" className="lva-btn primary" disabled={!allChosen.length} onClick={() => prepare(allChosen, false)}>
                Remind all ({groupItems(allChosen).length} emails)
              </button>
            )}
          </div>
          {groups.map(group => {
            const { bucket, school, due } = group[0];
            const chosen = group.filter(isPicked);
            return (
              <React.Fragment key={group[0].key}>
                <div className={`lva-${bucket}`}><strong>{school}</strong>, {fmt(due)}</div>
                {group.map(i => (
                  <div key={i.key} className="lva-row lva-item">
                    <label className="lva-who">
                      <input type="checkbox" checked={isPicked(i)}
                        onChange={e => setPicked(p => ({ ...p, [i.key]: e.target.checked }))} />
                      <span>
                        <strong>{i.name}</strong>
                        <small title={i.last ? `Last ${new Date(i.last).toLocaleDateString('en-GB')}` : undefined}>
                          {i.count ? `reminded ${i.count}×` : 'not reminded'}
                        </small>
                      </span>
                    </label>
                    {extending?.key === i.key ? (
                      <>
                        <input type="date" className="input lva-date" min={ymd(new Date())} value={extending.date}
                          onChange={e => setExtending({ key: i.key, date: e.target.value })} />
                        <button type="button" className="lva-btn" disabled={!extending.date} onClick={async () => {
                          if (await update(i, { deadline_override: extending.date })) setExtending(null);
                        }}>Save</button>
                        <button type="button" className="lva-btn" onClick={() => setExtending(null)}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="lva-btn" onClick={async () => {
                          if (await update(i, { received_at: new Date().toISOString() })) setLastReceived(i);
                        }}>Received</button>
                        <details className="lva-menu">
                          <summary className="lva-btn" aria-label={`More actions for ${i.name}`}>⋯</summary>
                          <button type="button" className="lva-btn" onClick={e => { closeMenu(e.currentTarget); setExtending({ key: i.key, date: '' }); }}>Extend</button>
                          <button type="button" className="lva-btn" onClick={e => { closeMenu(e.currentTarget); stopTracking(i); }}>Stop</button>
                        </details>
                      </>
                    )}
                  </div>
                ))}
                <div className="lva-row" style={{ justifyContent: 'flex-end' }}>
                  {group.length > 1 && (
                    <details className="lva-menu">
                      <summary className="lva-btn" aria-label="More send options">⋯</summary>
                      <button type="button" className="lva-btn" disabled={!chosen.length} onClick={e => { closeMenu(e.currentTarget); prepare(chosen, true); }}>
                        Remind separately ({chosen.length})
                      </button>
                    </details>
                  )}
                  <button type="button" className="lva-btn primary" disabled={!chosen.length} onClick={() => prepare(chosen, false)}>
                    Remind ({chosen.length})
                  </button>
                </div>
              </React.Fragment>
            );
          })}
        </div>
      </details>
      {lastReceived && (
        <div className="lva-row">
          <span className="fold-grow">Marked {lastReceived.name} as received.</span>
          <button type="button" className="lva-btn" onClick={async () => {
            if (await update(lastReceived, { received_at: null })) setLastReceived(null);
          }}>Undo</button>
        </div>
      )}
      {drafts.length > 0 && (
        <div className="modal-backdrop theme-modal">
          <div className="modal-panel lva-modal">
            {drafts.map((d, n) => (
              <div key={d.items[0].key} className="lva-group">
                <small>To: {d.items.map(i => i.address).join('; ')}</small>
                {(['cc', 'subject'] as const).map(field => (
                  <input key={field} className="input" aria-label={field} placeholder={field} value={d[field]}
                    onChange={e => setDrafts(all => all.map((x, k) => k === n ? { ...x, [field]: e.target.value } : x))} />
                ))}
                {!d.cc.trim() && <small className="lva-overdue">No principal in CC.</small>}
                <div className="lva-preview" dangerouslySetInnerHTML={{ __html: bodyFor(d.items, trainer) }} />
              </div>
            ))}
            <div className="modal-footer">
              <button type="button" className="btn" disabled={sending} onClick={() => setDrafts([])}>Cancel</button>
              <button type="button" className="btn btn-primary" disabled={sending} onClick={sendAll}>
                {sending ? 'Sending...' : `Send ${drafts.length} email(s)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
