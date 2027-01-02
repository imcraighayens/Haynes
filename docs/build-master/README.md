# Build master: Quik1 and the Ledger

Every change to Quik1 (quik1.app) and the Ledger (quik1ledger.com) is recorded here when it is made, with
the screens generated while building and testing it. This is the raw record. The full write-up is done later
from these files.

## Files

- `CHANGELOG.md`: one entry per change, newest first. Each entry says what changed, why, where it lives,
  how it was tested, what is still open, and whether it is live or on preview only.
- `screens/<date>/quik1/` and `screens/<date>/ledger/`: screenshots taken while building and testing.
  Screens are from sample data (demo mode or the local test server) unless marked otherwise. Screens that
  show real client details are never added here.

## Where the code lives

- Quik1 app: `quik1/index.html`. Quik1 server: `api/quik1.js` and `api/_lib/`.
- Ledger: the Vercel project `ledger-v1-preview` is built from `base.html` plus `patch*.txt` in number order.
  The patches and build files changed from this repository are kept in `ledger-src/` (see its README).

## How an entry is added

1. Make the change and test it (sample data, phone and desktop sizes).
2. Save the screenshots under `screens/<date>/<app>/` with plain names, for example
   `forgot-pin-popup-new-phone.png`.
3. Add an entry at the top of `CHANGELOG.md` and link the screens.
4. When something goes live, update its entry with the date and the deployment.
