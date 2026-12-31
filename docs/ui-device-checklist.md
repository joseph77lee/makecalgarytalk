# UI device checklist

Every UI/UX change (screens, sheets, dialogs, cards, navigation, CSS) must work on phones, tablets
and desktop, in Safari (WebKit) and Chrome (Chromium), before it is called **Verified**
(CLAUDE.md Rule 4). Chromium-only checks are not enough: on 2026-12-20 a sheet looked fine in
Chromium but on a real iPhone it drifted down with the list, would not scroll and sat under the
bottom navigation.

## 1. Run the automated device checks

```bash
# once per machine
cd frontend && npx playwright install webkit chromium

# local stack + (for the market sheets) the market seed
supabase start
docker exec -i supabase_db_makecalgarytalk psql -U postgres -v ON_ERROR_STOP=1 < supabase/dev/dev-seed-market-trades.sql

# all devices (about 6 minutes); BASE_URL only when a dev server is already running
cd frontend && BASE_URL=http://localhost:5173 npm run check:devices
# one device while iterating
BASE_URL=http://localhost:5173 npm run check:devices -- --project=iphone-se
```

`frontend/device-checks/sheets.spec.ts` opens each sheet on every device below and fails when:

- the sheet is not portalled to `<body>` (fixed overlays inside the scrolling `<main>` break on iOS)
- any edge of the sheet is off screen, or it is not centred / full width (up to 560px) on phones
- the close button or the footer (composer) cannot be tapped
- the bottom navigation covers the sheet; or, from 768px (tablet/desktop), any navigation button is
  covered by the sheet
- a touch in the sheet body does not reach the sheet's own scroll area, the sheet does not scroll, or
  the page behind it scrolls
- an input, textarea or select is under 16px (iOS zooms the page)
- the page scrolls sideways
- any console error or page error appears (never filter them)

A skipped test is not a pass: read the skip reason (usually the market seed is missing).

The market part opens a listing, a reserved trade chat with its More panel ("Oak bookshelf") and the
app's "Did you sell it to Ann?" question in the deal strip ("Coffee table", reserved 25 hours ago), then
follows the link at the bottom of Chats to Home → Market (My listings / From others, "Bought from Ann").

`frontend/device-checks/live-chat.spec.ts` runs once (iphone-13 project) with two people: Ben on the
phone page and Ann in a desktop page, both chats open; it fails unless each side's messages, Ann's
reservation and her sent address (Ben's "🏠 See address" button) appear live. Re-run the market seed before
it (it moves "Kids hockey skates" forward).

`frontend/device-checks/operator.spec.ts` opens every menu of the operator dashboard (`/?operator=…`) as Ann, a
resident and a visitor. The report queue and the actions on it are answered by the test, so nothing is removed or banned.

### Device matrix

| Project | Engine | Viewport (CSS px) | Why |
|---|---|---|---|
| `iphone-se` | WebKit | 320×568 | smallest iPhone, short screen |
| `iphone-13` | WebKit | 390×664 | common iPhone with Safari bars |
| `iphone-15-pro-max` | WebKit | 430×739 | large iPhone |
| `galaxy-s9-plus` | Chromium | 320×658 | narrow Android |
| `pixel-7` | Chromium | 412×839 | common Android (also the CI e2e device) |
| `ipad-mini` | WebKit | 768×1024 | tablet portrait at the `md` breakpoint (sheet docks left) |
| `ipad-mini-landscape` | WebKit | 1024×768 | tablet landscape, short height |
| `ipad-pro-11-landscape` | WebKit | 1194×834 | large tablet |
| `galaxy-tab-s9` | Chromium | 640×1024 | Android tablet below `md` (phone layout, centred 560px sheet) |
| `galaxy-tab-s4-landscape` | Chromium | 1138×712 | Android tablet landscape, short height |
| `desktop` | Chromium | 1440×900 | laptop/desktop |

## 2. Look at the screenshots

The run saves one screenshot per device and sheet in `.playwright-mcp/device-checks/<device>/`
(git-ignored). Open at least the smallest phone (`iphone-se`), one Android (`galaxy-s9-plus`), one
tablet portrait (`ipad-mini`), one tablet landscape (`ipad-mini-landscape`) and `desktop`, and check:

- [ ] The thing you changed is visible without hunting, and the next action is where the eyes are
- [ ] Nothing important sits under the top card, the bottom navigation, the notch or the home bar
- [ ] Text is not cut off in a way that hides meaning (long titles truncate with …, buttons do not wrap
      into two lines)
- [ ] Labels follow [`ux-guidelines.md`](ux-guidelines.md): a first-time user can tell what each button
      and menu item does; no names in buttons, menu items or hints
- [ ] Anything that shows a user's name was checked with a 24-character, no-space name on `iphone-se`
      and one tablet (no sideways scroll, no button pushed off, no question cut)
- [ ] Tap targets are at least about 36px high and not crowded together
- [ ] Phones (< 768px): sheet over a dimmed backdrop, full width with small gutters
- [ ] Tablets/desktop (≥ 768px): sheet docked left, map and bottom navigation usable beside it
- [ ] Dark mode: run once with the OS/browser in dark mode (or `colorScheme: 'dark'`) for colour changes

Note: headless WebKit does not draw `backdrop-filter` blur, so frosted panels look see-through in
WebKit screenshots. Judge readability on a real device.

## 3. Check on a real phone

Some things only a real device shows: the soft keyboard, momentum scrolling, the Safari/Chrome bars
appearing and hiding, safe areas.

```bash
cd frontend && npm run dev:phone
# then on the phone (same Wi-Fi): https://<Mac LAN IP>:5181/?devuser=2   (ipconfig getifaddr en0)
```

- [ ] Open the screen, scroll the page behind, then open the sheet: it sits in place and scrolls itself
- [ ] Tap into every input: the keyboard does not hide the input or the send button, and the page does
      not zoom
- [ ] Rotate the phone/tablet once
- [ ] Say in the report which real devices were checked, or that none were

## 4. When adding UI

- New sheet or dialog: use `BottomSheet` (already portalled, sized and docked per breakpoint). If it is
  something else that floats (`position: fixed`), render it into `document.body` with `createPortal`.
- Add the new sheet to `frontend/device-checks/sheets.spec.ts` so every device checks it from then on.
- Overlays inside an already-frosted sheet need an opaque background (`bg-panel-solid`): nested
  `backdrop-filter` does not blur.
- Inputs use `text-base` (16px) or larger.

## 5. Report

The report lists: `npm run check:devices` result (passed / failed / skipped), which screenshots were
looked at, which real devices were used, and what was not checked.
