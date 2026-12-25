import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast } from '../common';
import {
  DONE_LABEL,
  fetchHouseRecord,
  NOTE_REPORT_LABEL,
  NOTE_REPORT_REASONS,
  priceLabel,
  reportNote,
  trustLine,
  type HouseNote,
  type HouseRecord,
  type NoteReportReason,
  type Trade,
} from './market';
import { useMarket } from './store';
import { ListingSheet } from './ListingSheet';
import { TradeChatSheet } from './TradeChatSheet';
import { NoteList } from './MyMarketCard';

// One request per house while its sheet is open: the section and the 🤝 badge by the name share it.
const cache = new Map<string, { at: number; p: Promise<HouseRecord> }>();
function houseRecord(client: SupabaseClient, houseId: string, fresh = false): Promise<HouseRecord> {
  const hit = cache.get(houseId);
  if (!fresh && hit && Date.now() - hit.at < 30_000) return hit.p;
  const p = fetchHouseRecord(client, houseId);
  cache.set(houseId, { at: Date.now(), p });
  p.catch(() => cache.delete(houseId));
  return p;
}

function useHouseRecord(client: SupabaseClient, houseId: string) {
  const [record, setRecord] = useState<HouseRecord | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let alive = true;
    houseRecord(client, houseId, nonce > 0)
      .then((r) => alive && setRecord(r))
      .catch(() => alive && setRecord(null));
    return () => {
      alive = false;
    };
  }, [client, houseId, nonce]);
  return { record, reload: () => setNonce((n) => n + 1) };
}

/** 🤝 by the owner's name on a house (requirement v2.17 §9: Trusted trader at 👍 from 5 neighbours). */
export function TrustedTraderBadge({ client, houseId }: { client: SupabaseClient; houseId: string }) {
  const { record } = useHouseRecord(client, houseId);
  if (!record?.trust?.trusted) return null;
  return (
    <span className="ml-1 inline-block rounded-full border border-emerald-500/45 bg-emerald-500/15 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
      🤝 Trusted trader
    </span>
  );
}

function ReportNote({ client, note, onDone }: { client: SupabaseClient; note: HouseNote; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!note.canReport) return null;
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="shrink-0 font-semibold text-muted underline-offset-2 hover:text-accent hover:underline">
        Report
      </button>
    );
  return (
    <span className="flex w-full flex-wrap gap-1" role="group" aria-label="Why report this note?">
      {NOTE_REPORT_REASONS.map((r: NoteReportReason) => (
        <button
          key={r}
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            reportNote(client, note.id, r)
              .then(() => {
                showToast('Reported — thank you. The team will look at it.');
                onDone();
              })
              .catch((e) => showToast(errorMessage(e), 'error'))
              .finally(() => setBusy(false));
          }}
          className="rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] font-semibold text-ink disabled:opacity-50"
        >
          {NOTE_REPORT_LABEL[r]}
        </button>
      ))}
      <button type="button" onClick={() => setOpen(false)} aria-label="Cancel report" className="px-1 text-[11px] text-muted">
        ✕
      </button>
    </span>
  );
}

/**
 * The Market section on a house (requirement v2.28 §9): open listings (as on Browse), the trust summary and,
 * for signed-in residents, listings completed in the last 90 days (title and month) and 👍 notes signed only
 * "A neighbour in <community> · <month>". Nothing for someone the owner blocked; no prices in the history,
 * no partners, times, places, 😕 or no-show reports.
 */
export function HouseMarketSection({ client, houseId }: { client: SupabaseClient; houseId: string }) {
  const { record, reload } = useHouseRecord(client, houseId);
  const me = useMarket((s) => s.me);
  const loadMe = useMarket((s) => s.loadMe);
  const [openId, setOpenId] = useState<string | null>(null);
  const [chat, setChat] = useState<Trade | null>(null);
  const [reported, setReported] = useState<string[]>([]);
  const [allListings, setAllListings] = useState(false);
  useEffect(() => {
    if (!me) void loadMe(client);
  }, [client, me, loadMe]);

  if (!record || !record.open || record.hidden) return null;
  const empty = record.listings.length === 0 && record.recent.length === 0 && record.notes.length === 0 && (record.trust?.completed ?? 0) === 0;
  return (
    <div className="space-y-2" aria-label="Market on this house">
      <h3 className="text-sm font-semibold text-muted">Market</h3>
      {record.trust && <p className="text-[12.5px] text-muted">{trustLine(record.trust)}</p>}
      {empty && <p className="text-sm text-muted">No market activity yet.</p>}
      {record.listings.length > 0 && (
        <ul className="space-y-1.5" aria-label="Open listings">
          {(allListings ? record.listings : record.listings.slice(0, 3)).map((l) => (
            <li key={l.id}>
              <button type="button" onClick={() => setOpenId(l.id)} className="flex w-full items-center justify-between gap-2 rounded-xl bg-chip px-3 py-2 text-left">
                <b className="min-w-0 truncate text-[13.5px]">{l.title}</b>
                <span className="shrink-0 text-[13px] font-bold">
                  {l.reserved ? 'Reserved · ' : ''}
                  {priceLabel(l)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {record.listings.length > 3 && (
        <button type="button" onClick={() => setAllListings((v) => !v)} className="text-[12px] font-semibold text-accent">
          {allListings ? 'Show fewer' : `Show all ${record.listings.length} listings`}
        </button>
      )}
      {record.membersOnly ? (
        <p className="text-[12.5px] text-muted">Sign in to see recent trades and notes from neighbours.</p>
      ) : (
        <>
          {record.recent.length > 0 && (
            <div className="space-y-1">
              <p className="text-[12px] font-semibold text-muted">Recent trades (last 90 days)</p>
              <ul className="space-y-0.5 text-[12.5px]" aria-label="Recent trades">
                {record.recent.map((r, i) => (
                  <li key={`${r.title}-${i}`} className="flex justify-between gap-2 [overflow-wrap:anywhere]">
                    <span>
                      {DONE_LABEL[r.kind]} · {r.title}
                    </span>
                    <span className="shrink-0 text-muted">{r.month}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {record.notes.length > 0 && (
            <NoteList
              notes={record.notes.filter((n) => !reported.includes(n.id))}
              empty=""
              action={(n) =>
                record.mine ? null : (
                  <ReportNote
                    client={client}
                    note={n}
                    onDone={() => {
                      setReported((x) => [...x, n.id]);
                      reload();
                    }}
                  />
                )
              }
            />
          )}
        </>
      )}
      {openId && <ListingSheet key={openId} client={client} id={openId} onOpenChat={(t) => setChat(t)} onClose={() => setOpenId(null)} />}
      {chat && <TradeChatSheet key={chat.id} client={client} trade={chat} onChange={(t) => setChat(t)} onClose={() => setChat(null)} />}
    </div>
  );
}
