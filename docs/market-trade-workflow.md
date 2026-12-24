# Market trade workflow — every scenario

Status: **approved by the operator (2026-12-22)** with one change: front-door pickup is paid by cash or e-Transfer. Requirement v2.17. Replaces the draft of 2026-12-21 (Deal & meet card,
both-confirm credit). Based on the operator's decisions in the 2026-12-21/22 review:

> **Changed in requirement v2.23 (playtest, 2026-12-22)** — there is **no pickup time** in the app any more: times and
> places are agreed in the chat; no reminder emails. "Did you sell it to <name>?" is asked a day after reserving
> (Not yet → 2 days later). Both sides use **Cancel reservation**; End chat asks why (seller). One email goes to the
> other side when a reservation ends. No-show reports while reserved or 30 days after. The deal strip sits at the
> bottom, above the chips and the message box, with **More** (v2.21–v2.22).
>
> **Changed in requirement v2.20 (playtest step 2, 2026-12-22)** — the flow is **chat → reserved → done**. The
> appointment with an OK step is replaced by an optional **reminder time** that either side sets only after the
> listing is reserved for that chat (no OK; either side changes or removes it; removing it keeps the reservation).
> The chat shows messages only; a **deal bar** at the top says where the trade is and holds the next step's
> button(s); everything else is in ⋯; the app's questions appear in the deal bar. (v2.19's "cancel opens it again"
> is withdrawn: ending the trade with someone is the explicit Open again / I can't make it.)
>
> **Changed in requirement v2.18 (first playtest step, 2026-12-22)** — where this document says otherwise, these win:
> - **Handover ticks:** a listing ticks *🏠 pickup at my place* (door, porch, garage; on by default) and/or *📍 meet
>   somewhere*; sale listings also tick the payment accepted (*cash* on by default, *e-Transfer*, or both). No preferred
>   safe spot. In person or left out, and exactly how to pay, are agreed in the chat.
> - **No safe-spot list:** an appointment's place is "<giver>'s place" or a typed place (2–80 characters). The police
>   district lobbies appear only as a safety tip for bigger amounts.
> - **Pickup address:** the giver reserves first, then a **Send address** button appears; the address shows at once
>   (no 1-hour lock), is removed **48 hours after sending** unless the item is done (24 hours after Done), and stays
>   when the appointment changes. It goes at once on un-reserve, "Not picked up", an ended chat, a block, a removed
>   listing or a deleted account. The receiver's OK on a front-door appointment is no longer required.

1. **No Materials from the market.** Trades and listings earn nothing (requirement principle: growth comes
   only from Talk). The market is useful on its own; the game link is a small trust badge and the market-hall
   stalls, both earned only from 👍 reviews **written by other neighbours**.
2. **Karrot-style flow.** The listing says how the item is handed over; times are set in the chat with an
   **optional** appointment; the giver changes the listing state by hand (**Open → Reserved → Sold**) and the
   app asks at the right moments so it is not forgotten. Reviews after the trade are optional.
3. **Two ways to hand over:** **meet at a public safe spot** (Karrot's flow almost as-is) and **front-door
   (porch) pickup** (common in Calgary: the giver leaves the item out, the receiver picks it up and pays by
   cash or e-Transfer). Porch pickup needs one extra consent so a home address only ever goes to one agreed person.
4. **The house stays a house.** No stall or shop look at a resident's house. Trust shows as a small badge
   and in the house's Market section (M14E).

`requirement.md` stays the source of truth for rules. Once the operator approves this document, the
requirement (v2.17) and plan change first, then the code, and every scenario in §7 gets a DB test or a device
check (§11).

Research behind it: Karrot's official help centre (faq numbers in brackets), read 2026-12-21.

Marks in §7: **=** works like this today · **✎** works differently today, changes · **＋** new.

---

## 1. People and words

| Word | Meaning |
|---|---|
| **Owner** | The resident who posted the listing. |
| **Chat partner** | A resident who started a chat on the listing. One chat per partner; a listing can have many. |
| **Giver** | The person who hands the item over. Sell, free, swap: the owner. **Looking for**: the chat partner who brings the item. |
| **Receiver** | The person who gets the item. |
| **Appointment** | Optional: a day, time and place set in the chat. One side proposes, the other taps **OK**. Gives both sides reminders. |
| **Reserved** | The giver set the listing aside for one chat partner. Everyone else sees **Reserved**. |
| **Completed** | The giver marked the listing done (Sold / Given away / Swapped / Found) and picked who it went to. |
| **Review** | After completion, each side may leave 👍 (with an optional public note) or 😕 (private, to the operator). Optional. |

**Rule of roles:** every word that depends on direction (Offer/Counter, quick replies, Selling/Buying filter,
who reserves and completes, whose front door) follows **giver/receiver**, never owner/partner. On a
looking-for listing the giver is the partner, so the partner reserves and completes in their own chat (§7 A8).

| Listing kind | Giver | Price | Done label |
|---|---|---|---|
| Sell | owner | required on the listing; haggling in chat | Sold |
| Free | owner | none | Given away |
| Swap | owner | optional | Swapped |
| Looking for | the partner who has it | optional | Found |

---

## 2. Who can do what

Unchanged: browsing is open to everyone; chatting and posting need a signed-in, 18+ declared, **verified**
resident; 20 new chats and 10 listings per Calgary day.

---

## 3. Posting a listing

| Field | Required | Notes |
|---|---|---|
| Kind, title, description, photos, price (sell) | as today | scam-word and prohibited-item checks as today |
| **Handover** | yes, one choice: **Meet at a safe spot** / **Front-door pickup** / **Either** | default: Meet at a safe spot. Looking-for listings have no handover choice (the giver offers it in the chat). |
| **Preferred safe spot** | optional | picked from the safe-spot list near my community; shown on the listing |
| Address | **never** | only the community name is shown; the porch address is shared later, once, to one person (§6) |
| Date and time | **no** | set in the chat, if at all |

Karrot does the same: a preferred place on the listing (faq/9373), no date; times are set in the chat with an
optional appointment (faq/180).

No Materials for posting (today `market_post` gives +3, cap 2 a day; removed — decision Q8).

---

## 4. Listing states

```
                 giver reserves for one partner           giver marks done, picks who
  post ─▶ OPEN ───────────────────────────────▶ RESERVED ─────────────────────────────▶ COMPLETED
           ▲  ▲                                    │
           │  └──── giver un-reserves / receiver ──┘
           │        can't make it / "didn't happen"
           │
           └─ OPEN ──── giver marks done (picks a partner, or "someone outside the app") ──▶ COMPLETED
  Owner can close (delete) at any state before COMPLETED.  3 reports → HIDDEN.  Operator → REMOVED.
```

| State | Browse | Owner's My listings / house | New chats |
|---|---|---|---|
| Open | listed | Open · N chats | yes |
| Reserved | listed with **Reserved** | Reserved · <name> | no — **"Tell me if it's available again"** button (Karrot faq/532); decision Q1 |
| Completed | not listed | Sold / Given away / Swapped / Found · <name> | no |
| Closed by owner | not listed | Closed | no |
| Hidden (3 reports) | not listed; owner sees "Under review" | Under review | no |
| Removed (operator) | not listed | Removed | no |

The giver changes the state by hand (Karrot faq/41, faq/111). The app **asks** at these moments:

| Moment | The app asks the giver | One tap |
|---|---|---|
| An appointment is OK'd by both | "Reserve this for Ben?" | Reserve |
| The appointment time passed (meet) | "Did the trade with Ben happen?" | **Done** (Ben preselected) / **Didn't happen** (back to Open) / Change time |
| The appointment time passed (porch) | "Did Ben pick it up?" | **Picked up** / **Not picked up** (back to Open) / Change time |
| Reserved 7 days, no appointment or change | "Still reserved for Ben?" (once) | Keep / Open again / Done |

Each prompt is a line in the chat plus a badge on My listings. **No emails** for these (Karrot sends none);
the only market emails are the appointment reminders and the cancelled-appointment notice.

---

## 5. Chats and appointments

```
 CHAT ──(optional) appointment proposed ──OK──▶ APPOINTMENT SET ──time passes──▶ (giver's prompt, §4)
  │                    ▲   │ change                  │ change (needs OK again)
  │                    └───┘                         │ cancel (either side)
  └── ended: by either side / listing closed / sold to someone else / removed / blocked / left
```

- **Either side** may propose an appointment: day, time (Calgary, server-checked: in the future, ≤ 30 days;
  the server suggests the next sensible time), and place: a **safe spot** (any listed one), or the
  **giver's front door** — only if the listing allows front-door pickup, and only the giver can choose it.
- The other side taps **OK** (or proposes another). Once OK'd: reminders to **both** the day before and 1 h
  before (email, trade-reminder setting); the giver gets "Reserve this for Ben?".
- An appointment can exist without a reservation and a reservation without an appointment (Karrot allows
  both). Reserving with no appointment is fine for meet trades; porch needs one (§6).
- Changing an OK'd appointment needs OK again; reminders are re-queued. Cancelling it tells the other side in
  the chat and by one email; the listing stays as it is (the giver decides whether to open it again).
- Offer / Counter / Accept-offer chips stay as today (direction follows giver/receiver). Accepting an offer
  is a message; the app does not lock the price (Karrot does not either). The agreed price is never shown
  publicly.
- Scam warnings under messages stay as today. Payment guidance in the chat: **"Pay when you have the item.
  For front-door pickup, leave the cash where the giver asks, or send the e-Transfer after you pick it up."**

---

## 6. Front-door (porch) pickup — the extra steps

| Step | Who | What |
|---|---|---|
| 1 | Giver | Listing says Front-door pickup or Either. |
| 2 | Either | Appointment with place **"Ann's front door"** (only the giver can pick it). |
| 3 | Receiver | Taps **OK** on that appointment = consent to receive the address. Without it there is no address button. |
| 4 | Giver | Reserves for that receiver (asked automatically). |
| 5 | Giver | **Share address: now / 1 h before pickup**. Only for the reserved receiver with an OK'd porch appointment. Never saved to a profile. |
| 6 | Receiver | Sees the address at the chosen time. If it is not shared, the day-before email to the giver says "share the address". |
| 7 | Giver | After the time: **Picked up** (completed) / **Not picked up** (back to Open, address hidden at once). |
| — | System | Address hidden at once on cancel, un-reserve, change of receiver or Not picked up; erased 24 h after the trade ends. |

The receiver can also tap **"I picked it up"** in the chat; the giver then gets "Ben says he picked it up —
mark as given?" (one tap). Completion is still the giver's tap.

---

## 7. Scenarios

### A. Normal trades

| # | Scenario | Result | |
|---|---|---|---|
| A1 | **Sell, meet, no haggling.** Ben chats on Ann's $30 shovel ("Meet at a safe spot", preferred: CPS District 8). Ben proposes tomorrow 2 p.m. there; Ann OKs; the app asks Ann to reserve; she does. After 2 p.m. Ann taps Done (Ben preselected). | Reserved → Sold · Ben. Both may review. No Materials. | ✎ |
| A2 | **Haggling.** Ben 💵 $25, Ann 💵 $28, Ben taps Accept offer | messages only; then A1 | = |
| A3 | **No appointment.** They arrange everything by message; Ann reserves from the chat menu, later marks Done | works; no reminders | ＋ |
| A4 | **Done without reserving.** Ann sells to Ben straight from Open | Done → pick Ben from her chats | ＋ |
| A5 | **Sold outside the app.** Ann sold it to a coworker | Done → "Someone outside the app"; no reviews; open chats end "Sold to another neighbour" | ＋ |
| A6 | **Free item.** Ann gives away boxes | same flow, label "Given away" | = |
| A7 | **Swap.** | same flow, label "Swapped" | = |
| A8 | **Looking for.** Ann posts "Looking for a crib". Ben has one: Ben is the giver. He proposes a place (his front door allowed), reserves and marks Found in **his** chat. Ann's listing shows Reserved / Found. | other partners' chats end "Found with another neighbour" | ✎ (G15) |
| A9 | **Front-door pickup.** Ann's lamp, "Either". Ben proposes "Ann's front door" 6 p.m.; Ann OKs → reserves → shares the address "1 h before". Ben picks up at 6:20, leaves the cash in the mailbox as Ann asked (or sends an e-Transfer), taps "I picked it up"; Ann taps Picked up. | §6; address erased 24 h later | ✎ |
| A10 | Receiver proposes the giver's front door | not possible — only the giver can choose it; the receiver sees "Front-door pickup is Ann's choice" | = |
| A11 | Appointment changed after OK | needs OK again; reminders re-queued; porch address hidden until the new reveal time | = |

### B. Several chat partners

| # | Scenario | Result | |
|---|---|---|---|
| B1 | Ben and Cy both chat | Ann sees two chats; My listings "Open · 2 chats" | = |
| B2 | Ann reserves for Cy | Ben's chat shows "Reserved for another neighbour" + **Tell me if it's available again**; Ben can still message Ann | ✎ |
| B3 | Ann tries to reserve for Ben while reserved for Cy | "Reserved for Cy — open it again first?" → Cy is told | ＋ |
| B4 | Cy's reservation ends (un-reserved, Cy can't make it, didn't happen) | Open again; everyone who tapped "Tell me" gets one in-app notice, no email | ＋ |
| B5 | Ann marks Done with Cy | every other chat ends **"Sold to another neighbour"** (kind's label), unread once, no email | ✎ (G4) |
| B6 | Ann picks the wrong person at Done | the picked person sees "Ann marked this as sold to you" with **Not me** (7 days): completion goes back to Open and the operator sees a flag | ＋ |
| B7 | Two taps at once (reserve for Ben and for Cy) | server lock: one wins, the other gets "Reserved for someone else" | = |

### C. Cancelling and ending early

| # | Scenario | Result | |
|---|---|---|---|
| C1 | Either side ends a chat | chat ends "Ended by <name>", unread; if that person was reserved, the listing goes back to Open and the giver is told | ✎ |
| C2 | Either side cancels an OK'd appointment | other side told in chat + one email; reminders skipped; address hidden; listing state unchanged | ✎ |
| C3 | Receiver taps **I can't make it** while reserved | reservation ends → Open; giver told; appointment cancelled (C2) | ＋ |
| C4 | Giver un-reserves | receiver told "Ann opened the listing again"; appointment stays unless cancelled | ＋ |
| C5 | Giver taps the "Sold / unavailable" chip in a chat | asks "End this chat?" and ends it "Not available" | ✎ (G13) |
| C6 | **Owner closes a listing with open chats** | every chat ends "Listing closed by <owner>", unread once | ✎ (G2) |
| C7 | **Owner closes a reserved listing** | confirm "This cancels Ben's reservation"; Ben told (chat, plus email if an appointment was set) | ✎ (G3) |
| C8 | A proposed appointment is never OK'd and its time passes | shows "That time passed — propose another"; OK hidden | ✎ (G5) |
| C9 | A chat goes quiet forever | decision Q5: end after 30 days with no message, unless reserved | ＋ |

### D. After the meeting time

| # | Scenario | Result | |
|---|---|---|---|
| D1 | Giver taps Done | Completed; both get "Leave a review?" once (chat line), no email | ✎ |
| D2 | Giver taps **Didn't happen** | back to Open; receiver told; optional **Report a no-show** (to the operator) | ✎ |
| D3 | Giver never answers the prompt | listing stays Reserved; after 7 days "Still reserved?" once; then nothing more (Karrot leaves it too) | ＋ |
| D4 | Receiver came, giver did not show | receiver can **Report a no-show** from the chat after the time | ＋ |
| D5 | Both 👍 | reviews revealed; 👍 notes shown on each house (signed "A neighbour in <community> · <month>") | ✎ |
| D6 | One side reviews, the other never does | revealed after 7 days; the 👍 still counts for the person who received it | ✎ |
| D7 | 😕 Had a problem + note | the other side never sees it; the operator does; never public (decision Q7) | ✎ |
| D8 | Review window | up to 30 days after completion (Karrot allows 30 days, faq/144) | ＋ |
| D9 | Same pair trades again within 30 days | allowed; a 👍 between them counts once per 30 days for trust | ✎ |
| D10 | No-show reports | go to the operator queue; nothing automatic in v1.0; the operator can pause someone's market access (decision Q4) | ✎ |
| D11 | Porch, never picked up | giver taps Not picked up → Open, address hidden; optional no-show report | ＋ |
| D12 | Porch, address never shared | receiver's step shows "Not shared yet" + message button; the day-before email to the giver says to share it | ✎ (G18) |

### E. Safety, moderation and accounts

| # | Scenario | Result | |
|---|---|---|---|
| E1 | Scam pattern in a message | warning under the message; payment guidance line | = |
| E2 | Listing hidden by 3 reports | no new chats or appointments; a reservation can still be cancelled or completed; both see "Under review" (Q3) | ✎ (G7) |
| E3 | Operator removes a listing | every chat ends "Removed by the MakeCalgaryTalk team"; address erased; reminders skipped | ✎ (G7) |
| E4 | **Block** | one block for the whole site (Q2): no chats both ways, each other's listings hidden, live chats end "No longer available", silent (Karrot faq/16) | ✎ (G10) |
| E5 | Account deleted mid-trade | the other side's chat ends "This neighbour left"; reservation released; reminders skipped; reviews they wrote removed | ✎ (G8) |
| E6 | Market switched off after opening | new chats and listings stop; existing chats can still cancel, complete and review | ✎ |
| E7 | Verification is per community; a resident moves | existing chats continue; new chats and listings need verifying again | = |
| E8 | Daily limits | clear message | = |
| E9 | Fake trades to farm trust | no Materials to farm; trust counts only 👍 **received**, once per pair per 30 days, verified residents only; "Not me" flags; the operator view flags many 👍 inside a small group | ✎ |

### F. Notices

| Event | Chat (unread) | Email |
|---|---|---|
| New message; appointment proposed / OK'd / changed | ✅ | — |
| Appointment cancelled | ✅ | one, to the other side |
| Reserved for me / reservation ended | ✅ | — |
| Sold to someone else, listing closed, removed | ✅ (once) | — |
| "Tell me if it's available again" fires | in-app notice | — |
| Appointment reminders | — | day before + 1 h before, both |
| Giver's after-time prompt, "Still reserved?", "Leave a review?" | ✅ | — |

---

## 8. Trust, badge and stalls (no Materials)

| Where | What | Who sees it |
|---|---|---|
| House Market section (M14E) | open listings; completed in the last 90 days as title + month (no price, no partner); "👍 from N different neighbours · M completed"; 👍 notes signed "A neighbour in <community> · <month>" | signed-in residents, not blocked |
| Small badge next to the house name | 🤝 **Trusted trader** after 👍 from 5 different neighbours (Q9) | anyone who opens the house |
| Market-hall stalls on the map | up to 5 stalls for the residents with the most 👍 from different neighbours in the last 90 days; tiers at 1 / 5 / 15 (Q9) | everyone on the map |

- Counted: 👍 reviews **received**, from verified residents, one per pair per 30 days. Never counted: my own
  actions, completions alone, 😕 (operator only), no-show reports (operator only).
- Houses never get a stall or shop look.
- Decoration gifts: a relationship exists after a completed trade between the two (replaces "both
  confirmed").

---

## 9. What changes from today (v2.16)

**Removed:** Deal & meet card and "Ask for a card"; the giver-sends-first rule; both-confirm credit; trade
Materials (+10) and `market_post` (+3); the after-meeting question (👍/😕/✗) with its 48 h close and 7-day
credit windows; undo, objection and disputes; after-meeting check-in emails; the trust formula with no-show
penalties.

**Added:** handover + preferred spot on the listing; optional appointment with OK; Reserved state set by
the giver, with app prompts; Done with "pick who" (or outside the app) and **Not me**; "Tell me if it's
available again"; reviews after completion (optional, 30 days, revealed when both wrote or after 7 days);
no-show reports to the operator; 🤝 badge; stall ranking by 👍; one `end_reason` per chat (`ended`,
`listing_closed`, `sold_elsewhere`, `removed`, `blocked`, `left`, `not_available`, `quiet`) shown through one
label function.

**Kept:** safe spots, porch address rules (one-time, share now / 1 h before, erased 24 h after), reminders,
scam warnings, reports, verification, 18+, daily limits, chat chips, My listings, the M14E house section.

**Requirement sections to update (v2.17):** §13 trade flow, credit, ratings, anti-farming and stall line;
§11 Materials table (remove `trade` and `market_post`); §9 house Market table (😕 and no-shows no longer
shown as counts); §14 email list (remove check-ins); metrics table ("Confirmed trades" → completed per week
and review rate); glossary (Trust score). PLAN: M14D scope and handoff, M14E.

## 10. Decisions for the operator

| ID | Question | Recommendation |
|---|---|---|
| Q1 | New chats on a Reserved listing? | No; "Tell me if it's available again" instead (Karrot allows chats; we keep givers from being flooded). |
| Q2 | Blocking in the market | One block for the whole site, silent. |
| Q3 | Listing hidden by reports with a reservation | No new chats or appointments; the reservation can still be cancelled or completed. |
| Q4 | No-shows | Reports to the operator only; the operator can pause market access. No automatic penalty in v1.0. |
| Q5 | Quiet chats | End after 30 days with no message, unless reserved. |
| Q6 | Listings never expire | Keep for v1.0; expiry and "renew" as [Update]. |
| Q7 | 😕 in public? | Never public, not even as a count (Karrot hides negative reviews, faq/16, faq/17). |
| Q8 | Remove `market_post` Materials too? | Yes — same reasoning as trades. |
| Q9 | Badge and stall thresholds | Badge at 5 different neighbours; stall tiers 1 / 5 / 15; ranking window 90 days. |
| Q10 | Show completed listings for 1 day under "Just sold" (Karrot faq/69)? | No for v1.0 (simpler). |

## 11. Tests

Every row in §7 maps to at least one test before the module is marked Ready for playtest: server rules in
`supabase/tests/database/market.test.sql` (and `notify.test.sql` for emails), each public call tested as
anon too; screens in a two-person device check under `frontend/device-checks/` (Ben on iPhone WebKit, Ann on
desktop) covering A1, A3–A5, A8–A9, B2, B5–B6, C3, C6–C8, D1–D2, D11 and E4. The report lists every row that
was not tested.
