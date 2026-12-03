import { useCallback, useEffect, useState } from 'react';
import { getSupabaseClient, readSupabaseConfig } from '../common';
import { endAnnouncement, listAnnouncements, saveAnnouncement, type Announcement, type AnnouncementDraft, type AnnouncementKind } from './announcementsApi';

const KINDS: [AnnouncementKind, string][] = [
  ['notice', '📢 Notice'],
  ['event', '🎉 Event'],
  ['maintenance', '🛠 Maintenance'],
];

/** Write, edit and take down the Calgary Board's announcements (requirement.md v1.59 §11, §21). */
export function AnnouncementsAdmin({ today }: { today: string }) {
  const blank = useCallback((): AnnouncementDraft => ({ id: null, kind: 'notice', title: '', body: '', starts_on: today, ends_on: '' }), [today]);
  const [list, setList] = useState<Announcement[] | null>(null);
  const [draft, setDraft] = useState<AnnouncementDraft>(blank);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const client = () => {
    const cfg = readSupabaseConfig();
    return cfg.ok ? getSupabaseClient(cfg.config) : null;
  };
  const reload = useCallback(() => {
    const c = client();
    if (c) void listAnnouncements(c).then(setList, (e: unknown) => setMessage(String(e)));
  }, []);
  useEffect(reload, [reload]);

  const save = async () => {
    const c = client();
    if (!c) return;
    setBusy(true);
    const problem = await saveAnnouncement(c, draft);
    setBusy(false);
    setMessage(problem ?? (draft.id ? 'Saved.' : 'Posted to the Calgary Board.'));
    if (!problem) {
      setDraft(blank());
      reload();
    }
  };

  return (
    <section className="mb-8">
      <h2 className="mb-2 font-bold text-slate-800">📌 Calgary Board announcements</h2>
      <div className="mb-3 space-y-2 rounded-2xl bg-white p-3 shadow-sm">
        <div className="flex flex-wrap gap-1">
          {KINDS.map(([k, label]) => (
            <button key={k} type="button" onClick={() => setDraft({ ...draft, kind: k })} className={`rounded-full px-3 py-1 text-xs font-semibold ${draft.kind === k ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-700'}`}>
              {label}
            </button>
          ))}
        </div>
        <input value={draft.title} maxLength={80} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Title" aria-label="Title" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
        <textarea value={draft.body} maxLength={500} rows={3} onChange={(e) => setDraft({ ...draft, body: e.target.value })} placeholder="Text (optional)" aria-label="Text" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <label>
            From <input type="date" value={draft.starts_on} onChange={(e) => setDraft({ ...draft, starts_on: e.target.value })} aria-label="Start date" className="rounded-lg border border-slate-200 px-2 py-1" />
          </label>
          <label>
            Until <input type="date" value={draft.ends_on} onChange={(e) => setDraft({ ...draft, ends_on: e.target.value })} aria-label="End date" className="rounded-lg border border-slate-200 px-2 py-1" />
          </label>
          <span className="text-slate-400">(no end date: stays until taken down)</span>
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={busy || !draft.title.trim()} onClick={() => void save()} className="rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {draft.id ? 'Save changes' : 'Post'}
          </button>
          {draft.id && (
            <button type="button" onClick={() => setDraft(blank())} className="rounded-xl bg-slate-100 px-4 py-2 text-sm text-slate-700">
              Cancel
            </button>
          )}
        </div>
        {message && <p role="status" className="text-xs text-slate-600">{message}</p>}
      </div>
      <ul className="space-y-1">
        {list?.length === 0 && <li className="text-sm text-slate-500">No announcements yet.</li>}
        {list?.map((a) => (
          <li key={a.id} className={`flex items-start justify-between gap-2 rounded-xl bg-white px-3 py-2 text-sm shadow-sm ${a.ended ? 'opacity-50' : ''}`}>
            <span className="min-w-0">
              <span className="font-semibold text-slate-800">
                {KINDS.find(([k]) => k === a.kind)?.[1].split(' ')[0]} {a.title}
              </span>
              <span className="block text-[11px] text-slate-500">
                {a.starts_on}
                {a.ends_on ? ` – ${a.ends_on}` : ''}
                {a.ended ? ' · taken down' : ''}
              </span>
            </span>
            {!a.ended && (
              <span className="flex shrink-0 gap-1">
                <button type="button" onClick={() => setDraft({ id: a.id, kind: a.kind, title: a.title, body: a.body, starts_on: a.starts_on, ends_on: a.ends_on ?? '' })} className="rounded-lg bg-slate-100 px-2 py-1 text-xs">
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const c = client();
                    if (c && window.confirm(`Take down "${a.title}" now?`)) void endAnnouncement(c, a.id).then(reload);
                  }}
                  className="rounded-lg bg-rose-50 px-2 py-1 text-xs text-rose-700"
                >
                  Take down
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
