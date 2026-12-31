// src/components/StatsTiles.tsx
import React, { useState } from 'react';
import './LvaReminders.css';
interface Props { stats: any; custom: any; totalOverride: string }
const OPEN_KEY = 'statsOpenSections';
const readOpen = (): Record<string, boolean> => {
  try { return JSON.parse(localStorage.getItem(OPEN_KEY) || '{}') || {}; } catch { return {}; }
};
export const StatsTiles: React.FC<Props> = ({ stats: s, custom, totalOverride }) => {
  const [open, setOpen] = useState(readOpen);
  const training = Object.entries<string>(custom.trainingDelivered?.values || {}).filter(([, v]) => v !== '');
  const total = totalOverride || training.reduce((a, [, v]) => a + (Number(v) || 0), 0) || '–';
  const perf = [
    ['Thriving', s.thriving, 'var(--c-perf-thriving)'],
    ['Functioning', s.functioning, 'var(--c-perf-functioning)'],
    ['Developing', s.developing, 'var(--c-perf-developing)'],
  ] as const;
  const line = (label: string, value: React.ReactNode) => (
    <div key={label} className="sp-line"><span>{label}</span><strong>{value}</strong></div>
  );
  const section = (title: string, hint: React.ReactNode, body: React.ReactNode) => (
    <details className="fold" open={!!open[title]} onToggle={e => {
      const isOpen = e.currentTarget.open;
      setOpen(prev => {
        const next = { ...prev, [title]: isOpen };
        try { localStorage.setItem(OPEN_KEY, JSON.stringify(next)); } catch { /* storage full or blocked */ }
        return next;
      });
    }}>
      <summary><strong className="fold-grow">{title}</strong><span>{hint}</span></summary>
      <div className="fold-body">{body}</div>
    </details>
  );
  const tiles: [React.ReactNode, string, string?][] = [
    [s.visitedSchools, 'visits', 'purple'],
    [s.visitedTeachers, 'teachers', 'purple'],
    [total, 'trainings', 'lime'],
    [s.lvaCount, 'videos'],
    [custom.ir?.value || '–', 'IR'],
  ];
  return (
    <>
      <div className="sp-grid">
        {tiles.map(([value, label, tone]) => (
          <div key={label} className={`sp-tile ${tone || ''}`}><strong>{value}</strong>{label}</div>
        ))}
      </div>
      {section('Training delivered', total,
        <div>{training.length ? training.map(([n, v]) => <span key={n} className="sp-chip">{n} <strong>{v}</strong></span>) : '–'}</div>)}
      {section('Schools and teachers', `${s.exclusiveSchools}, ${s.activeTeachers}`, [
        line('Active schools', s.exclusiveSchools),
        line('Shared schools', s.sharedSchools),
        line('Active teachers', s.activeTeachers),
        line('Mutual teachers', s.mutualTeachers),
        line('Visits per year', s.totalVisitCount),
      ])}
      {section('Performance', `${s.thriving.pct}% thriving`, <>
        <div className="sp-bar">{perf.map(([n, p, c]) => <div key={n} style={{ flex: p.count, background: c }} />)}</div>
        {perf.map(([n, p]) => line(n, `${p.count} (${p.pct}%)`))}
      </>)}
      {section('Notes', '', <>
        <strong>Other projects</strong><div style={{ whiteSpace: 'pre-wrap' }}>{custom.otherProjects?.value || '–'}</div>
        <strong>Special notes</strong><div style={{ whiteSpace: 'pre-wrap' }}>{custom.specialNotes?.value || '–'}</div>
      </>)}
    </>
  );
};
