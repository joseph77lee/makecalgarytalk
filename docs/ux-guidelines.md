# UX guidelines — actions, labels and names

Every action a resident can take (buttons, menu items, chips, steps in a flow, confirm dialogs, notices)
is decided from a **first-time user's point of view first**, before code. These rules come from the
market playtests of 2026-12-22, where the trade chat was reworked many times because labels and steps
made sense to the builder but not to a first-time user (requirement v2.17 → v2.24).

## 1. Before deciding any action

Answer these in the plan (CLAUDE.md Rule 1) and show a small mock of the screen:

1. **What does the user want to do at this moment?** Put the action where their eyes already are, in the
   order they act (talk first, then act on the trade). One job, one place: do not split one task between
   the top and the bottom of a screen.
2. **Can they tell what it does from the words on the screen alone?** Use a plain verb that says the
   result ("Cancel reservation", "Send address", "I received the item"). Avoid words with a second
   meaning ("I got it" reads as "I understand") and internal names ("handover", "prompt", "reminder time").
   **Icons on their own are fine when almost everyone reads them the same way**: ✕ close, ← back,
   › / > go to, ▾ ▴ open / close, 🔍 search, ✓ done, a trash can for delete. Use text (or icon + text)
   when the icon could mean several things: "⋯" in the header was not understood, so it became "More".
3. **What happens after the tap, and is it reversible?** Say it in the confirm or in a short grey hint
   ("The listing opens for others; the chat goes on"). Ask first for anything others will see or that
   ends something (sell, cancel, end chat, send an address).
4. **Is the same action named the same for everyone?** Both sides of a trade use the same words for the
   same thing ("Cancel reservation" for seller and buyer).
5. **Do people need it?** If people will do it another way anyway (times and places are agreed in the
   chat), do not add a feature that repeats it. Fewer, clearer actions beat more options.
6. **How many choices are on screen?** At most one or two buttons for the next step; everything else in
   a clearly labelled menu ("More"), each item one short line plus an optional grey hint.
7. **Keep messages and system state apart.** A chat window shows people's messages only; state lives
   in one place (the deal strip), not as lines or cards between messages.

## 2. User names in labels

Display names can be **24 characters with no spaces** (`accounts.profiles.display_name`, 2–24).

- **Never put a name in a button or a menu item.** "Reserve", "Send", "✓ Sold", "Cancel reservation",
  "Report a no-show" — the person is already named next to it.
- **Titles and one-line strips:** shorten the name (12 characters + "…", `shortName()` in
  `frontend/src/modules/market/market.ts`) and keep the rest of the sentence whole
  ("Did you sell it to ChristopherA…?").
- **Panels, confirms and details** have room: show the full name, and when a title shortened it, show
  the full name once at the top of the details ("Trading with …").
- **Let long words break** (`[overflow-wrap:anywhere]`) wherever a name can appear in running text;
  headers truncate on one line.
- **Grey hints never contain a name** ("Asks the seller to mark it sold").

## 3. How to check

- Write the labels into the plan with the long-name case, e.g. "Chatting with ChristopherA…".
- Screen-check with a 24-character, no-space name (temporarily set a local dev user's display name, put
  it back afterwards) on `iphone-se` and one tablet, both sides of the flow: no sideways scroll, no
  button pushed off the strip, no question cut so its meaning is lost.
- Read every new label out loud as a first-time user would. If it could mean two things, rename it.
- Add a unit test for any text helper that builds a sentence with a name (`dealLine`).
