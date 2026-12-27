import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast } from '../common';
import {
  DONE_LABEL,
  fetchHouseListings,
  fetchHouseNotes,
  fetchHouseRecord,
  NOTE_REPORT_LABEL,
  NOTE_REPORT_REASONS,
  priceLabel,
  reportNote,
  trustLine,
  type HouseNote,
  type HouseRecord,
  type Listing,
  type NoteReportReason,
  type Trade,
} from './market';
import { useMarket } from './store';
import { ListingSheet } from './ListingSheet';
import { TradeChatSheet } from './TradeChatSheet';
import { LoadMore, NoteList } from './MyMarketCard';
import { usePaged } from './usePaged';

// One request per house while its sheet is open: the section and the 🤝 badge by the name share it.
const cache = new Map<string, { at: number; p: Promise<HouseRecord> }>();
function houseRecord(client: SupabaseClient, houseId: string, viewer: string, fresh = false): Promise<HouseRecord> {
  const key = `${houseId}|${viewer}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < 30_000) return hit.p;
  const p = fetchHouseRecord(client, houseId);
  cache.set(key, { at: Date.now(), p });
  p.catch(() => cache.delete(key));
  return p;
}

// `viewer` changes when someone signs in or out (a ?house= link can open before the session is ready).
function useHouseRecord(client: SupabaseClient, houseId: string, viewer: string) {
  const [record, setRecord] = useState<HouseRecord | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let alive = true;
    houseRecord(client, houseId, viewer, nonce > 0)
      .then((r) => alive && setRecord(r))
      .catch(() => alive && setRecord(null));
    return () => {
      alive = false;
    };
  }, [client, houseId, viewer, nonce]);
  return { record, reload: () => setNonce((n) => n + 1) };
}

/** 🤝 by the owner's name on a house (requirement v2.17 §9: Trusted trader at 👍 from 5 neighbours). */
export function TrustedTraderBadge({ client, houseId, viewer }: { client: SupabaseClient; houseId: string; viewer: string }) {
  const { record } = useHouseRecord(client, houseId, viewer);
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
 * The Market section on a house (requirement v2.29 §9), short however much the owner trades: the first 3
 * open listings (See all, 20 at a time; each opens the listing as on Browse), the trust summary and, for
 * signed-in residents, the number of trades in the last 90 days with the latest 3 (title and month) and the
 * number of 👍 notes with the latest 2 (See all notes), signed only "A neighbour in <community> · <month>".
 * Nothing for someone the owner blocked; no prices in the history, no partners, times, places, 😕 or no-shows.
 */
export function HouseMarketSection({ client, houseId, viewer }: { client: SupabaseClient; houseId: string; viewer: string }) {
  const { record, reload } = useHouseRecord(client, houseId, viewer);
  const loadMe = useMarket((s) => s.loadMe);
  const [openId, setOpenId] = useState<string | null>(null);
  const [chat, setChat] = useState<Trade | null>(null);
  const [reported, setReported] = useState<string[]>([]);
  const [allListings, setAllListings] = useState(false);
  const [allNotes, setAllNotes] = useState(false);
  // The listing sheet reads the market "me" (signed in, verified); refresh it when the viewer changes.
  useEffect(() => {
    void loadMe(client);
  }, [client, viewer, loadMe]);
  const listings = usePaged<Listing>(`l-${houseId}-${viewer}`, (o) => fetchHouseListings(client, houseId, o), record?.listingsCount ?? 0, allListings);
  const notes = usePaged<HouseNote>(`n-${houseId}-${viewer}-${reported.length}`, (o) => fetchHouseNotes(client, houseId, o), record?.notesCount ?? 0, allNotes);

  if (!record || !record.open || record.hidden) return null;
  const empty = record.listingsCount === 0 && record.recentCount === 0 && record.notesCount === 0 && (record.trust?.completed ?? 0) === 0;
  const shownListings = allListings ? listings.items : record.listings;
  const shownNotes = (allNotes ? notes.items : record.notes).filter((n) => !reported.includes(n.id));
  const sub = 'text-[12px] font-semibold text-muted';
  return (
    <div className="space-y-2" aria-label="Market on this house">
      <h3 className="text-sm font-semibold text-muted">Market</h3>
      {record.trust && <p className="text-[12.5px] text-muted">{trustLine(record.trust)}</p>}
      {empty && <p className="text-sm text-muted">No market activity yet.</p>}
      {record.listingsCount > 0 && (
        <div className="space-y-1">
          <p className={sub}>Selling now ({record.listingsCount})</p>
          <ul className="space-y-1.5" aria-label="Open listings">
            {shownListings.map((l) => (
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
          {!allListings && record.listingsCount > record.listings.length && (
            <button type="button" onClick={() => setAllListings(true)} className="text-[12.5px] font-semibold text-accent">
              See all {record.listingsCount} listings
            </button>
          )}
          {allListings && <LoadMore shown={listings.items.length} total={record.listingsCount} loading={listings.loading} onMore={listings.loadMore} />}
        </div>
      )}
      {record.membersOnly ? (
        <p className="text-[12.5px] text-muted">Sign in to see recent trades and notes from neighbours.</p>
      ) : (
        <>
          {record.recentCount > 0 && (
            <div className="space-y-1">
              <p className={sub}>
                {record.recentCount} trade{record.recentCount === 1 ? '' : 's'} in the last 90 days
              </p>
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
          {record.notesCount > 0 && (
            <div className="space-y-1">
              <p className={sub}>👍 notes ({record.notesCount})</p>
              <NoteList
                notes={shownNotes}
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
              {!allNotes && record.notesCount > record.notes.length && (
                <button type="button" onClick={() => setAllNotes(true)} className="text-[12.5px] font-semibold text-accent">
                  See all notes ({record.notesCount})
                </button>
              )}
              {allNotes && <LoadMore shown={notes.items.length} total={record.notesCount} loading={notes.loading} onMore={notes.loadMore} />}
            </div>
          )}
        </>
      )}
      {openId && <ListingSheet key={openId} client={client} id={openId} onOpenChat={(t) => setChat(t)} onClose={() => setOpenId(null)} />}
      {chat && <TradeChatSheet key={chat.id} client={client} trade={chat} onChange={(t) => setChat(t)} onClose={() => setChat(null)} />}
    </div>
  );
}
