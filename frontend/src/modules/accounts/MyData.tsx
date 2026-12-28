import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast } from '../common';
import { deleteMyAccount, exportMyData } from './api';
import { useAccount } from './store';

/**
 * My data (requirement §18): download everything the site keeps about me, delete my account,
 * and the legal pages.
 */
export function MyData({ client }: { client: SupabaseClient }) {
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const data = await exportMyData(client);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      a.download = 'makecalgarytalk-my-data.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await deleteMyAccount(client, confirm);
      useAccount.getState().leaving();
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
      showToast('Your account was deleted. Thank you for being a neighbour.');
      window.setTimeout(() => window.location.assign('/'), 1500);
    } catch (e) {
      showToast(errorMessage(e), 'error');
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2 border-t border-line pt-3 text-[13px]">
      <p className="font-semibold">Your data</p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={busy} onClick={() => void download()} className="min-h-10 rounded-xl bg-chip px-3 font-semibold disabled:opacity-50">
          Download my data
        </button>
        <button type="button" onClick={() => setDeleting((d) => !d)} className="min-h-10 rounded-xl bg-chip px-3 font-semibold text-accent">
          Delete my account
        </button>
      </div>
      {deleting && (
        <div className="space-y-1.5 rounded-xl border border-accent px-3 py-2">
          <p>
            This deletes your account, house, posts, comments, guestbook entries, decorations and trades for good. Purchase records are kept for tax without your name. Cancel any monthly support first.
          </p>
          <label className="block">
            <span className="text-muted">Type DELETE to confirm</span>
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-line bg-panel px-2" autoComplete="off" />
          </label>
          <button type="button" disabled={busy || confirm !== 'DELETE'} onClick={() => void remove()} className="min-h-10 rounded-xl bg-accent px-3 font-semibold text-on-accent disabled:opacity-50">
            Delete forever
          </button>
        </div>
      )}
      <p className="text-[12px] text-muted">
        <a href="/terms" className="underline">
          Terms
        </a>{' '}
        ·{' '}
        <a href="/privacy" className="underline">
          Privacy
        </a>{' '}
        ·{' '}
        <a href="/credits" className="underline">
          Credits
        </a>{' '}
        · <a href="mailto:hello@makecalgarytalk.com" className="underline">hello@makecalgarytalk.com</a>
      </p>
    </div>
  );
}
