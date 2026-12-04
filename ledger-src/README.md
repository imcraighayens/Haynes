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
- `brand.mjs`: runs after the build (see `vercel.json`). Builds the app icons and
  favicon from `img/logo-word.png`, puts the logo on the Quik1 access and Assess
  pages, adds the Activity card (`q1log.js`) to the Quik1 access page, and bumps
  the service worker cache.
- `q1log.js`: the read-only Activity card (who did what and when) for the chosen
  client on the Quik1 access page.
- `vercel.json`: the build command, ending with `node brand.mjs out`.
