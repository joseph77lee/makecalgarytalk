# Market trade workflow — every scenario

Status: **draft for operator review (2026-12-21)**. Based on `requirement.md` v2.16 §13 and the code on
`module/m14d-market-chat-blocks` (commit `1f34a02`).

This document is the single map of how a neighbour-to-neighbour trade moves, what each person sees and can
do at every point, and what happens in every unusual case. `requirement.md` stays the source of truth for
rules; this document spells the rules out scenario by scenario so the screens, the server and the tests
can be checked against one list. Once the operator approves it, code changes follow it, and every
scenario in §6 gets a DB test or a device check (§9).

Marks used in §6: ✅ works today · ⚠️ gap, fix proposed · ❓ decision needed from the operator.

---

## 1. People and words

| Word | Meaning |
|---|---|
| **Owner** | The resident who posted the listing. |
| **Other side** | The resident who started a chat on the listing. A listing can have many chats, one per other side. |
| **Giver** | The person who hands the item over. On sell, free and swap listings: the owner. On a **looking for** listing: the other side (they bring the item). |
| **Receiver** | The person who gets the item: the other side on sell/free/swap, the owner on looking for. |
| **Plan** | The one Deal & meet card: price, place, Calgary time. (On screen today: "Deal & meet card".) |
| **Agreed** | The receiver (or giver, on a changed plan) accepted the plan. The listing shows **Pending** to everyone else. |
| **Answer** | The one question after the meeting time: 👍 Went well / 😕 Had a problem / ✗ Didn't meet. |
| **Confirmed trade** | Both sides answered 👍 or 😕 within 7 days. Only these earn Materials (+10 each) and trust. |

**Rule of roles:** every screen word that depends on direction (Offer/Counter, "Sold", quick replies,
"Selling/Buying" filter, who sends the first plan, whose front door) follows **giver/receiver**, never
owner/other. ⚠️ G15: today several of these follow owner/other, which is backwards on looking-for
listings.

| Listing kind | Giver | Price on the plan | Done label |
|---|---|---|---|
| Sell | owner | required | Sold |
| Free | owner | none | Given away |
| Swap | owner (both bring something; the owner's place is the default) | optional | Swapped |
| Looking for | other side | optional | Found |

---

## 2. Who can do what

| Person | Browse | Start a chat | Post a listing |
|---|---|---|---|
| Visitor / signed out | ✅ | — | — |
| Signed in, not 18+ declared | ✅ | asks for 18+ first | asks for 18+ first |
| 18+, not verified | ✅ | — ("verify to trade") | — |
| Verified 18+ resident | ✅ | ✅ (20 new chats per Calgary day) | ✅ (10 per Calgary day) |

---

## 3. Listing states

```
          post                 plan agreed                 first answer / 48 h auto-close
 (none) ───────▶  OPEN  ───────────────────────▶ PENDING ─────────────────────────────▶ CLOSED (done)
                   ▲  │                          │   ▲                                        │
                   │  │ owner closes             │   │ undo / objection (within 48 h)         │
                   │  ▼                          │   └────────────────────────────────────────┘
                   │ CLOSED (by owner)           │ cancel / didn't meet / no-show
                   └─────────────────────────────┘ (listing reopens)
 Any state: 3 reports → HIDDEN (only the owner sees it) · operator → REMOVED
```

| State | Browse shows | Owner's My listings | New chats |
|---|---|---|---|
| Open | listed | Open · N chats / Open · no chats yet | yes |
| Pending | listed, "Pending" | Pending | no (existing chats stay, read-only steps) |
| Closed (done) | not listed | Sold / Given away / Swapped / Found, or "Did it happen?" when closed by time with no answer | no |
| Closed by owner | not listed | Closed | no |
| Hidden (reports) | not listed (owner still sees it) | Hidden — under review ⚠️ G7 | no |
| Removed (operator) | not listed | Removed ⚠️ G7 | no |

---

## 4. Trade states and timers

```
 CHAT ──plan──▶ PLAN SENT ──accept──▶ AGREED ──meeting time──▶ AFTER MEETING ──first 👍/😕──▶ CLOSED
  │                │ ▲ change            │ ▲ change (new plan,     │                            │
  │                └─┘                   │ │  needs accepting)      │ 48 h, no answer            │ both answer
  │                                      └─┘                       ▼                            ▼
  │                                                         CLOSED BY TIME              CONFIRMED (+10 each)
  └──────── cancel (either side, any time before the meeting) ──▶ CANCELLED
```

| Timer | Value | Effect |
|---|---|---|
| Plan time | 2 h ahead on the hour, 9 a.m.–9 p.m. suggested; must be future and ≤ 30 days | |
| Reminders | day before, 1 h before (both sides, email, trade-reminder setting) | queued on agree, skipped on change/cancel |
| After-meeting check-ins | meeting + 1 h, 10 a.m. next Calgary day | at most two; skipped once that person answers |
| Close window | 48 h after the meeting | undo / objection allowed; then auto-close if nobody answered |
| Answer window | 7 days after the meeting | both must answer inside it for credit; ratings revealed at the end |
| Pair limit | 30 days | same two people earn credit once per 30 days |
| Porch address | erased 24 h after the trade ends | |
| Messages | deleted 30 days after the trade ends | held while a no-show, dispute or report is open |

---

## 5. What each side sees (the step card under the chat)

| Trade state | Giver sees | Receiver sees |
|---|---|---|
| Chat, no plan | "Agreed on the details? Send one plan with price, your place and a time." **[📋 Send plan]** | "When you agree, <giver> sends a plan (price, place, time) for you to accept." (no button; ❓ D1) |
| Plan sent by me | "Your plan · waiting for <name>" **[Change]** | same |
| Plan sent by them | "<name>'s plan" **[Accept] [Change…]** | same |
| Plan sent, its time passed, not accepted | ⚠️ G5 today: still "Accept" (server refuses). Proposed: "That time passed — send a new plan" | "That time passed — <giver> will send a new one" |
| Agreed, porch, address not shared | **[Share address: now / 1 h before]** | "Waiting for <giver> to share the one-time address" ⚠️ G18 |
| Agreed | "✓ Agreed" + plan; ··· Cancel | same |
| Listing pending with someone else | "You agreed with <name> — <this person> sees Pending" | "Pending with another neighbour — this reopens if it falls through" |
| After the meeting, not answered | "How did the trade with <name> go?" 👍 / 😕 / ✗ | same |
| I answered, they did not | "Thanks — waiting for <name>" **[Undo]** (48 h) | same |
| They answered, I did not | "<name> confirmed — confirm so you both get +10" | same |
| Both answered | "Both confirmed" + their 👍 note (😕 shows only "had a problem") | same |
| Closed by time, nobody answered | "Did it happen?" 👍 / 😕 / ✗ (✗ = relist) | "Did it happen?" 👍 / 😕 / ✗ |
| Cancelled by them | "<name> cancelled · time" (+ "You don't need to go" if the meeting was ahead) | same |
| Listing closed / sold to someone else | ⚠️ G2/G4 today: "Cancelled", no notice | |

---

## 6. Scenarios

### A. Normal trades

| # | Scenario | Expected | Today |
|---|---|---|---|
| A1 | **Sell, no haggling.** Ben chats on Ann's $30 shovel; Ann sends a plan ($30, safe spot, tomorrow 2 p.m.); Ben accepts; they meet; both 👍 | Pending → Sold; +10 each; trust +1; ratings shown | ✅ |
| A2 | **Sell with haggling.** Ben 💵 Offer $25; Ann 💵 Counter $28; Ann sends plan | plan starts at $28 (last offer in chat) | ✅ |
| A3 | Ben wants to know the place/time before Ann sends a plan | Ben uses a chat chip ("📍 When & where?") or types; Ann sends a plan | ⚠️ D1 (today: "Ask for a card" button) |
| A4 | Ann accepts an offer with the "Accept offer" chip | the chip sends the message **and opens the plan form at that price** | ⚠️ D1 (today: text only) |
| A5 | **Free item.** Ann gives away boxes; plan has no price | Given away; no Materials difference from sell | ✅ |
| A6 | **Swap.** Plan price optional; owner's place by default | Swapped | ✅ (not playtested) |
| A7 | **Looking for.** Ann posts "Looking for a crib"; Ben has one: Ben is the giver, sends the plan, may pick his own front door, shares his address | Found; chips/labels say Ben offers, Ann receives | ⚠️ G15 (chips, Offer/Counter and Selling/Buying filter follow owner/other) |
| A8 | Front-door pickup: giver picks "Your front door"; after agreeing, shares address now or 1 h before | receiver sees "<giver>'s front door", the address at the right time; erased 24 h after the end | ✅ |
| A9 | Receiver changes a plan: time, price, another safe spot; keeps the giver's front door if it was chosen; cannot pick it otherwise | | ✅ (v2.16) |
| A10 | Plan changed after agreeing | needs accepting again; address cleared; reminders re-queued; listing stays Pending | ✅ |

### B. Several buyers

| # | Scenario | Expected | Today |
|---|---|---|---|
| B1 | Ben and Cy both chat on the shovel | Ann sees two chats; My listings "Open · 2 chats" | ✅ |
| B2 | Ann agrees with Cy | Ben sees "Pending with another neighbour"; Ann's chat with Ben says "You agreed with Cy"; Ben cannot get a plan | ✅ |
| B3 | Two plans accepted at the same moment | one wins, the other gets "another trade is already confirmed" | ✅ (server lock) |
| B4 | Cy's trade is cancelled / didn't meet | listing reopens; Ben's chat continues | ✅ |
| B5 | Cy's trade closes (first answer or 48 h) | Ben's chat ends with **"Sold to another neighbour"** (or "Given away…"), marked unread once, no email | ⚠️ G4 (today: silent "Cancelled") |
| B6 | After B5, Cy undoes or objects within 48 h (trade reopens as agreed) | Ben's chat stays ended; if it falls through again Ben can start a new chat | ✅ by design (document it) |
| B7 | A new person opens a Pending listing | can read it, cannot start a chat ("Pending") | ✅ |

### C. Cancelling and ending early

| # | Scenario | Expected | Today |
|---|---|---|---|
| C1 | Either side cancels a chat before any plan | chat ends; other side sees "Cancelled by <name>", unread | ✅ |
| C2 | Either side cancels an agreed trade before the meeting | listing reopens; address hidden; reminders skipped; other side told in chat + one email; no trust change | ✅ |
| C3 | Owner taps "Sold / unavailable" chip | should end that chat with a clear label, not only send text | ⚠️ G13 (today: text only; the chat stays open) |
| C4 | **Owner closes a listing with open chats** | every chat ends: "Listing closed by <owner>", unread once | ⚠️ G2 (today: cancelled silently) |
| C5 | **Owner closes a listing with an agreed trade** | confirm "This cancels your meeting with <name>", then the C2 path (notice + email) | ⚠️ G3 (today: the agreed trade stays open on a closed listing) |
| C6 | Owner sold it outside the app | close the listing (C4/C5) | ✅ after G2/G3 |
| C7 | A chat goes quiet forever while the listing stays open | stays in Active ❓ D5 (auto-end after 30 days with no message?) | |
| C8 | Plan time passes without being accepted | both see "That time passed"; giver sends a new plan; Accept hidden | ⚠️ G5 |

### D. After the meeting

| # | Scenario | Expected | Today |
|---|---|---|---|
| D1 | Both 👍 within 7 days | Confirmed; +10 each; ratings shown | ✅ |
| D2 | One 👍, the other never answers | closed at the first answer; no credit; reminder chat card + max two emails | ✅ |
| D3 | 😕 Had a problem + note | counts as confirm; the other side sees only "had a problem"; note to operator | ✅ |
| D4 | First answer closes the trade; the other says ✗ Didn't meet within 48 h | trade reopens as agreed + dispute: reschedule / cancel / report | ✅ |
| D5 | Confirmer undoes within 48 h while the other has not answered | back to after-meeting | ✅ |
| D6 | Nobody answers in 48 h | closed by time; giver's My listings "Did it happen?"; both can still answer up to 7 days | ✅ |
| D7 | After D6, giver says ✗ | "Didn't happen · relisted"; listing open again; the other side told | ✅ |
| D8 | No-show report against someone who did not come | trust −; trade ends | ✅ |
| D9 | No-show report against someone who already answered 👍 | becomes a dispute, no penalty | ✅ |
| D10 | Same pair trades again within 30 days | works; no Materials; "pair limit" text | ✅ |
| D11 | Agreed with front-door pickup but the giver never shared the address | receiver sees "not shared yet" + message button; the day-before reminder to the giver says "share the address" | ⚠️ G18 |

### E. Safety, moderation and accounts

| # | Scenario | Expected | Today |
|---|---|---|---|
| E1 | Scam pattern in a message (prepayment, overpay) | warning under the message | ✅ |
| E2 | Listing gets 3 reports → hidden | open chats ❓ D3: freeze new plans but let an agreed trade finish / cancel, with a "under review" note | ⚠️ G7 |
| E3 | Operator removes a listing | every live trade ends: "Removed by the MakeCalgaryTalk team", address erased, reminders skipped | ⚠️ G7 (today: trades stay, every action says "listing not found") |
| E4 | **Blocking** | ❓ D2: there is no market block. Proposed: the existing guestbook block also applies to the market (they cannot start a chat with me, live chats end as "no longer available", we do not see each other's listings) | ⚠️ G10 |
| E5 | A trader deletes their account mid-trade | the other side's trade ends with "This neighbour left", reminders skipped | ⚠️ G8 (today: the trade row is deleted with the account; the meeting vanishes with no notice; queued reminders not checked) |
| E6 | Operator switches the market off after opening | ❓ D4: new chats/listings stop; existing trades can still cancel and answer | ⚠️ (today: every market call is refused) |
| E7 | Verification: earned once per community; a resident who moves community is not verified there | existing trades continue; new chats and listings need verifying again | ✅ (not tested) |
| E8 | Daily limits (20 chats, 10 listings) | clear message | ✅ |

### F. Notices

| Event | Chat (unread) | Email | Live update |
|---|---|---|---|
| New message / new plan / plan accepted | ✅ | — | ✅ |
| Agreed meeting cancelled | ✅ | one, to the other side | ✅ |
| Sold to someone else / listing closed / removed | ⚠️ G2/G4/G7 | — | ✅ |
| Day before / 1 h before | — | both | — |
| After the meeting (×2) | ✅ | both, until answered | — |

---

## 7. Gaps (⚠️) — proposed fixes

| ID | Gap | Fix |
|---|---|---|
| G2 | Closing a listing ends chats silently | set `cancelled_by = owner` + reason `listing_closed`; label "Listing closed by <owner>"; unread once |
| G3 | Closing a listing leaves an agreed trade open | confirm dialog; then the normal cancel path (notice + email) |
| G4 | Sold to another buyer: other chats end silently | reason `sold_elsewhere`; label "Sold to another neighbour" / kind's done label; unread once, no email |
| G5 | Plan time passed, not accepted: stuck with a dead Accept | stage `plan_expired`; giver gets "Send a new plan"; Accept hidden |
| G7 | Hidden/removed listing leaves trades stuck | removed: end trades with reason `removed`; hidden: see D3 |
| G8 | Account deletion deletes the other side's trade silently | on delete, end the other side's live trades with reason `left` before the cascade (or keep the trade with a null person); skip reminders |
| G10 | No market block | see D2 |
| G13 | "Sold / unavailable" chip only sends text | the chip asks "End this chat?" and ends it with reason `declined` |
| G15 | Chips, Offer/Counter, filter use owner/other | switch to giver/receiver everywhere |
| G18 | Porch address never shared | receiver's step shows a message nudge; day-before email to the giver says to share it |

One new column covers G2/G4/G7/G8/G13: `market.trades.end_reason` (`cancelled`, `listing_closed`,
`sold_elsewhere`, `removed`, `left`, `declined`, `didnt_happen`), shown through one label function.

## 8. Decisions for the operator (❓)

| ID | Question | Recommendation |
|---|---|---|
| D1 | How the receiver asks for a plan | No separate button: a chip "📍 When & where?" in the chip row, a plain hint in the step box; the giver's "Accept offer" chip opens the plan form at that price. Rename "Deal & meet card" on screen to **"Meet-up plan"**. |
| D2 | Blocking in the market | One block for the whole site: the guestbook block also stops market chats both ways and hides each other's listings; silent, as today. |
| D3 | Listing hidden by reports with live trades | No new plans; an agreed meeting can still be cancelled or answered; both see "Under review". |
| D4 | Market switched off after opening | Existing trades can still cancel and answer; only new chats and listings stop. |
| D5 | Quiet chats | End a chat with no plan after 30 days without a message ("Ended — no reply"). |
| D6 | Listings never expire | Keep for v1.0; listing expiry and "renew" as an [Update]. |

## 9. Tests

Every row in §6 maps to at least one test before the module is marked Ready for playtest:
server rules in `supabase/tests/database/market.test.sql` (and `notify.test.sql` for emails); screens in a
two-person device check under `frontend/device-checks/` (Ben on iPhone WebKit, Ann on desktop) covering
A1–A4, A7, B2, B5, C3–C5, C8, D4, D6–D7 and E4. The report lists any row that was not tested.
