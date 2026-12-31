# Ledger (quik1ledger.com) patches kept in git

The live Ledger is the Vercel project `ledger-v1-preview`. It is built from
`base.html` plus `patch*.txt` files applied in number order by `build.mjs`.
Only the files changed from this repository are kept here until the whole
Ledger source is moved in. Every change is also written up in
`docs/build-master/CHANGELOG.md`.

- `patch57.txt`: client activity bell (agents and admins), Activity log with a
  Who filter, read state shared by all staff (an `ACTIVITY SEEN` logbook row).
- `patch58.txt`: ID number field under Personal in Add / Edit client, saved
  through the server so Quik1 ID sign-in works; only the last 4 digits shown.
- `patch59.txt`: client form Save on every step, payslip and bank statement
  uploads with trays, green/amber step bar.
- `patch60.txt`: the uploaded "The ledger" logo on the sign-in product list and
  caption.
- `patch61.txt`: "Asked for a PIN reset" label and staff reminder in the bell.
- `patch62.txt`: other-loans row layout on the loan page.
- `patch63.txt`: admin can delete a test application with the manager code.
- `patch64.txt`: Ledger says when bank entries fail to load or a read hits the
  1,000-row cap; the bell pauses while the tab is hidden.
- `patch65.txt`: application documents open again (View, Download, preview), and
  files of any type show under "Other".
- `patch66.txt`: a bell item opens a pop-up with what happened and the task
  (Approve a Quik1 withdrawal there; Decline opens Withdrawals for the reason).
- `patch67.txt`: Quik1 opens inline in the sidebar like Reports (Withdrawals, To pay out, Client limits, Access);
  loans awaiting payout are a known status and count as nothing out with clients.
- `patch68.txt`: every change or save ends with a confirmation pop-up (warnings keep their own notice).
- `brand.mjs`: runs after the build (see `vercel.json`). Builds the app icons and
  favicon from `img/logo-word.png`, puts the logo on the Quik1 access and Assess
  pages, adds the Activity card (`q1log.js`) to the Quik1 access page, and bumps
  the service worker cache. It also swaps the browser confirm boxes on the Quik1
  access page for the page's own pop-up.
- `q1log.js`: the read-only Activity card (who did what and when) for the chosen
  client on the Quik1 access page.
- `aff.mjs` (31 Dec 2026): last build step. "Affordability" card for the signed form, the document checker skips
  that form, and scroll bars hidden on every page. The live build command ends `&& node aff.mjs out`; the
  `vercel.json` here is older than the live one.
- `vercel.json`: the build command, ending with `node brand.mjs out`.
