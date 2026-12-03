# Ledger (quik1ledger.com) patches kept in git

The live Ledger is the Vercel project `ledger-v1-preview`. It is built from
`base.html` plus `patch*.txt` files applied in number order by `build.mjs`.
Only the files changed from this repository are kept here until the whole
Ledger source is moved in.

- `patch57.txt`: client activity bell (agents and admins), Activity log with a
  Who filter, read state shared by all staff (an `ACTIVITY SEEN` logbook row).
