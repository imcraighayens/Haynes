# Build master changelog: Quik1 and the Ledger

Newest first. Status is either **Preview** (built and tested, waiting for Craig's go) or **Live**.
Screens are in `screens/<date>/`.

---

## 2026-12-29

### Quik1 staff activation: number and first PIN set in the Ledger
- **Status:** Live 29 Dec 2026, on Craig's "push n go live". Migration applied first. Rollback: `dpl_HWrkk88cLsGjwTzMBePiySx7Dnjv`.
- **Asked for:** "want to activate a phone number for quik1 and without a client activating it"; PRD signed off with "go" (29 Dec).
- **Access folder:** shows the number (masked), linked phone and who set the PIN. **Activate** takes the number twice and a first PIN twice. No SMS, no invite link. The phone links the first time the client signs in with ID number + PIN, inside the existing 24-hour window.
- **Rules:** ID number must be on file; one client per number; replacing a different number on file needs a second tap; only admins can activate, change or switch off a number, or bring back revoked access.
- **First withdrawal:** the client must choose their own PIN first (`own_pin`), then the same request is sent.
- **Go live in this order:** 1. apply `20261229140000_quik1_staff_activation.sql`, 2. merge to master. Until step 1, Activate answers "isn't available yet" and everything else works as before.
- **Known limits:** the number is not verified; PIN sets are capped at 5 per staff member per 15 minutes; an admin using Set PIN later does not ask the client to change it.
- **Tests:** `tests/api/staff-activation.test.js`.

### Quik1 payouts: cancel, contract opens inside Ledger, branded contract
- **Status:** Live 29 Dec 2026, on Craig's "yes".
- **Asked for:** "add ability to cancel this mandate and also the contract to have a view option in the application not external also add some branding to the contract" (29 Dec).
- **Cancel payout** (admins, only before pay-out): needs a reason and an FNB check. The loan is archived, the contract and signed PDF are kept, the client is told, no 24-hour hold. NuPay is never changed; the pop-up says whether the mandate also collects another loan.
- **Passed repayment date:** the card now says do not pay out, and Mark paid out is off. The server already refused it, but the card told staff to pay at FNB first.
- **View contract** opens inside Ledger with the Ecoloans letterhead and signing record. Download PDF stays.
- **New signed PDFs** carry the letterhead. The wording and its fingerprint are unchanged; PDFs already signed are not replaced.

## 2026-12-17

### Quik1 phone alerts (push notifications)
- **Status:** Preview. Branch `quik1-client-push`. Switched **off** for every client until Craig's go (see Roll-out).
- **Asked for:** "can the webapp send push notifications" then "build it in for quik1"; PRD signed off with "go" (17 Dec). Follows the 10 Dec decision that Quik1 clients get push too, and the 9 Dec rule that decisions reach the client straight away.
- **A client gets an alert when:** a withdrawal is approved or declined, a contract is waiting, money is paid out, a payment is collected, Ecoloans sends a message or checks a payout account, their PIN is reset, and at 08:00 the day before a debit.
- **Lock screen (POPIA):** a fixed general line only, for example "Your request has an update. Open Quik1 to see it." No name, amount, reference, or the words loan, approved or declined. The detail is in the app behind PIN or Face ID.
- **Service messages only.** No offers or limit-increase pushes. Those are credit marketing and need their own opt-in (POPIA, NCA) before they are built.
- **Quik1:** one "Turn on alerts?" pop-up after sign-in, in the Face ID pop-up style (Not now holds for two weeks), and one "Phone alerts" switch at the top of Notifications. Nothing else on the v5 design changed.
- **Rules:** one phone per client; alerts stop on sign out or when access is revoked; decisions go at any hour because a person just made them; collected payments wait for 08:00 if they land overnight.
- **iPhone:** works only after Add to Home Screen (the switch says so). Every alert is also in the app, so no client depends on push alone.
- **Database (additive):** `q1_push_subscriptions`, `q1_push_events`, triggers on `q1_messages`, `loans.instalments_paid` and `q1_temp_pin_sets`, one daily job at 08:00 SAST. A failed alert can never block a save. Clients, loans and balances are not touched. Migration `20261217090000_quik1_client_push.sql`.
- **Sender:** edge function `quik1-push` (source in `supabase/functions/quik1-push/`). It reuses the web-push keys already in the vault for the Ledger alerts; no new secret.
- **Roll-out:** `q1_settings` row `push`, value `{ "mode": "off" | "pilot" | "all", "clients": [ids] }`. No row means off: no pop-up, no switch, nothing can sign up. Pilot first, then all.
- **Tests:** `tests/api/push.test.js`, `tests/quik1-push.test.js`.
- **Screens (sample data):** `screens/2026-12-17/quik1/alerts-offer-popup-390.png`, `alerts-switch-on-390.png`, `alerts-switch-off-360.png`.
- **Not built:** SMS fallback for clients without push; marketing alerts; a Ledger screen for the roll-out switch (it is set in the database for now).

---

## 2026-12-08 (evening)

### Face ID fix and quik1.app links: Live
- **Face ID** (PR #96, `440d28b`): database rule fixed (applied 19:12 SAST), production deploy `dpl_73TZid2rV1VszAgm2d2DyrxYRE14`. Face ID could never be saved before. Clients 15, loans 81, unchanged.
- **Client links** (PR #95, `c102817`): invite and sign-in links always open on quik1.app. Production deploy `dpl_FRgJxywo5srq8ThrXo4jTcdwLcZb`.

### Withdrawal flow: pop-ups, payout account, decision
- **Status:** Live, 8 Dec 21:44 SAST. PR #97 squash-merged (`74e61aa`), production deploy `dpl_CCdJusS3pa3Hdtk5UrGoTpDrbgzB` (roll back: `dpl_FRgJxywo5srq8ThrXo4jTcdwLcZb`). Table `q1_payout_changes` applied 21:30 (row security on, no public access). End-to-end run on a test client still to do.
- **Asked for:** "I want these as pop up and also test the entire flow ... if approved then notification should come saying funds will reflect in the registered account if one is not loaded the app will pop up the edit card details".
- **Quik1:** withdraw steps and Status are content-sized pop-ups. No payout account on file: "Add the account we pay into" pop-up, then the request is sent. Approved or declined shows once as a pop-up (approved names the bank and the last 4 digits only).
- **Ledger Withdrawals:** payout chip per row; Approve needs a NuPay mandate and a verified account; decline needs a reason; "Check new account" with Verify or Reject.
- **Fraud guard:** an account added in the app waits in `q1_payout_changes` and only reaches the client record when staff verify it (own name, bank letter or account check).
- **Data:** 8 of 15 clients already have an account number on file; the other 7 will be asked for one on their next withdrawal.
- **Not built:** phone push notifications (phase 2); a "change payout account" button in Profile.
- **Screens (sample data):** `screens/2026-12-08/quik1/withdrawal-flow-sample.png`, `screens/2026-12-08/ledger/withdrawals-sample.png`.

---

## 2026-12-08

> **Go-live, 8 Dec 2026, 11:53 SAST** (Craig: "Go all"). Quik1 and server: PR #93 squash-merged (`15bb695`), ecoloans `dpl_4AB66i2t6qaFY163Jm67ocM167HR`. Ledger: `dpl_CyBm2oFoQ5hsRg9JEft9jHndgUKZ` on quik1ledger.com (rollback: `dpl_8jaNe2gyS8jrzrQLCxG4qBhu7Q5u`). Database: migration `20261208100000_ledger_docs_bucket_and_grants`.

### Ledger: application documents open again, with View and Download
- **Status:** Live (see go-live above). Checked on quik1ledger.com with EW-1100: four files, preview opens.
- **Asked for:** "fix the documents access for me as i need to open them yet i cant create an ability to doenload and view them as clinets sent them in ledger".
- **Cause:** the viewer looked for the reference with a word boundary, but the pop-up joins the client's name onto it ("NameEW-1100"), so it never switched on. The files, storage rules and links were fine.
- **What changed (`ledger-src/patch65.txt`):** reference found wherever it sits; each file has View and Download; the preview has Open in new tab, Download and Close; file names show in full; any file type the website adds later shows under "Other". Links last 2 minutes and need a signed-in staff session.
- **Screens:** `ledger/application-documents-desktop-sample.png`, `ledger/application-documents-phone-sample.png` (sample data).

### Ledger Quik1 access page: the page's own "Are you sure?" pop-up
- **Status:** Live.
- **Why:** the browser confirm box froze the page, and Vercel reported "INP 1,881 ms" on `button.btn` (screenshot from Craig, 4 Dec).
- **What changed (`ledger-src/brand.mjs`):** Send a new access code, Reset their phone and Remove access ask in an in-page pop-up. Cancel, Escape or tapping outside does nothing; Confirm runs the action once.
- **Screens:** `ledger/quik1-access-confirm-desktop-sample.png`, `ledger/quik1-access-confirm-phone-sample.png`.

### Quik1: a home-screen shortcut picks up new versions by itself
- **Status:** Live.
- **Asked for:** "when we have quick1 saved as a weblink shortcut on screen how can we push update without reinstall".
- **What changed (`quik1/index.html`):** when the app comes back to the front (and every 5 minutes), it asks the server whether the page changed and reloads, but only on the sign-in screen with nothing typed and no tap in the last 15 seconds. A signed-in client is never reloaded.
- **Tested:** `tests/quik1-fresh-check.test.js` (7 tests) and a browser run.

### Database: documents bucket and permission clean-up
- **Status:** Applied 8 Dec 2026. No row read, changed or removed (15 clients, 80 loans before and after).
- **What changed:** private `ledger-docs` bucket (PDF, JPG, PNG, WEBP, 10 MB) so staff uploads on client and loan pages work; staff can read and add, nobody can overwrite or delete through the API. Backup tables closed to signed-in users. TRUNCATE, TRIGGER and REFERENCES removed from signed-in users on every table (TRUNCATE skips row security and the no-delete triggers; no app uses it).
- **Still open:** leaked-password check (Supabase dashboard, Craig); POPIA retention period for payslips and bank statements.

## 2026-12-04

> **Go-live, 4 Dec 2026, 09:40 SAST.** Quik1: PR #87 squash-merged to master (`9bc8351`), production deploy `dpl_364yuDMaAnDx3DWB6q5BWjCmQuJG` on quik1.app. Ledger: production deploy `dpl_CXySHr4Y1MGLUkSJMQVw8ppy1iTc` on quik1ledger.com (patches 58 to 61, logo, Activity card). To roll back the Ledger, promote `dpl_AVpQSbcmbTZbxkBfuiuRao9T7yun` (patch57).

### Data reads: time limit, fixed page order, and loud failures
- **Status:** Live, 8 Dec 2026 11:53 SAST (Craig: "Go all"). PR #93, master `15bb695`; ecoloans `dpl_4AB66i2t6qaFY163Jm67ocM167HR`; Ledger `dpl_CyBm2oFoQ5hsRg9JEft9jHndgUKZ` (rollback: `dpl_8jaNe2gyS8jrzrQLCxG4qBhu7Q5u`).
- **Review fix:** a reply that starts and then stalls is cut off by the same 12-second limit (Codex P2).
- **Asked for:** "polish the database features of pulling data and make sure is protected and run codetest and polish errors".
- **What changed (server, used by Quik1 and the Ledger):**
  - Every database call now stops after 12 seconds and answers "Database timed out" (504), so a page can retry. Before, a stalled call could hang until the platform killed it.
  - Document upload and signed-link calls to storage have a time limit too (20 s and 10 s).
  - A full read of clients, loans, employees, applications, logbook, bank entries, petty cash or expenses is always paged in a fixed order (by id, or id as the tie-break). Once a table passes 1,000 rows this stops a row being skipped or repeated between pages. The loan sync and the NuPay import both rely on that list to tell an existing loan from a new one.
- **What changed (Ledger, `ledger-src/patch64.txt`, not deployed yet):**
  - If bank entries fail to load, the Ledger now says so. Before, it silently showed cash figures as if there were no bank entries.
  - If a read hits the 1,000-row cap, the Ledger warns that totals are incomplete.
  - The bell stops polling while the tab is hidden and checks once when staff come back.
- **Database review (read-only, nothing changed):** every table has row security on; the public key can read and write nothing; staff tables need an active employee row; client PIN, session and device tables are reachable only by the server; the logbook is append-only and clients, loans, bank entries and the logbook cannot be hard-deleted.
- **Found then:** missing `ledger-docs` bucket, backup-table grants, leaked-password check off. The first two are fixed below; the last is a Supabase dashboard switch only Craig can turn on.
- **Where:** `api/_lib/supabase.js`, `api/_lib/storage.js`, `ledger-src/patch64.txt`.
- **Tested:** `tests/db-client.test.js` (6 new tests); full suite 485 pass, 0 fail; Ledger load checked against a stand-in database for a clean load, a failed bank read, a capped read and a failed client read; layout harness clean at 1280, 390 and 320 wide.
- **Screens:** none. No visible change unless a read fails.

### Ledger: an admin can delete a test application with the manager code
- **Status:** Live, 4 Dec 2026 10:50 SAST. Server: PR #91, master `3da808e`. Ledger: production deploy `dpl_8jaNe2gyS8jrzrQLCxG4qBhu7Q5u` (rollback: `dpl_ACuewqUDDhs9vWoKPLccVJ1rRDmh`).
- **Review fix:** a deleted application is also hidden from the staff inbox feed and from the client, and can no longer be decided.
- **Asked for:** "allow admin to delete application with the code needed before deleting"; "we only deleting test applications not the real ones from the public those we keep under declined".
- **What changed:**
  - Applications page: an admin sees "Delete test" on an application that is still Waiting or Declined.
  - The pop-up needs three things: a tick that it is a test, a reason, and the manager code.
  - The server checks the admin, the code (`LEDGER_MANAGER_PIN`, the existing manager code) and the status. Five wrong codes lock that admin out for 15 minutes.
  - An approved application, or one that became a loan, can never be deleted.
  - Nothing is erased: the application's status becomes `deleted`, with who, when and why kept on the row, and the logbook gets an "APPLICATION DELETED" entry. The Ledger hides deleted applications.
  - No database structure change.
- **Assumption:** "the code" is the existing manager code. Craig did not pick between the options offered.
- **Where:** `api/_lib/app-delete.js`, route `POST /api/ledger/applications/delete` in `api/ledger.js`, `ledger-src/patch63.txt`.
- **Tested:** `tests/ledger-app-delete.test.js` (6 tests); dialog at 1280 and 390 wide on sample data.
- **Screens:** `ledger/delete-test-application-desktop-sample.png`, `ledger/delete-test-application-phone-sample.png` (sample data).

### Quik1: sign-in tabs match the phone
- **Status:** Live, 4 Dec 2026 10:32 SAST (PR #90, master `149f724`; Craig: "make all changes", "go").
- **Asked for:** "sign and pin on the quik1 are the same thing, pin should be when you already been given access and your ID has already signed in now you can just use FaceID or pin to login not ID everytime".
- **What changed:**
  - New phone: the bar shows one way in, "Sign in" (ID + PIN), plus Sign up. The separate PIN and Face ID tabs are gone there.
  - Phone that signed in before: the bar shows Face ID and PIN only. No ID. "Not <name>? Sign in with ID" still switches accounts.
- **Where:** `quik1/index.html`: `knownPhone`, `authDockItems` filter.
- **Tested:** new phone, known phone and "Not you" at 390x844, no page errors. Full `npm test`.
- **Screens:** `quik1/signin-new-phone-one-tab.png`, `quik1/signin-known-phone-pin-faceid.png`.

### Quik1: spacing and alignment pass on every sheet and pop-up
- **Status:** Live, 4 Dec 2026 10:13 SAST (PR #89, master `5417e28`).
- **Asked for:** "fix all small designs flaws like these where the padding and spacing is not well done" (screenshot of the Statements header).
- **What changed:**
  - Sheet titles had 2px under the yellow rule; they now have 18px above and 12px below.
  - One left edge (20px) for the rule, the title and the body on every sheet. Before it was 24, 22 and 18.
  - Settings title had its own tighter spacing; it now matches the rest.
  - Pop-ups: the yellow rule is gone, the title lines up with the X, and the X sits 16px from the top and right.
  - Withdraw pop-up: the progress bar and the X share one row; the repeated step name is gone.
  - Empty states on Statements and My Agreement are a quiet centred card, not a stray divider.
  - Quik1 Card: the card row no longer collapses on short phones (320x568).
- **Where:** `quik1/index.html`: `data-q-sheet-rule`, `data-q-sheet-title`, `data-q-step-name`, pop-up CSS block.
- **Tested:** all 11 sheets and both withdraw steps at 390x844 and 320x568, no page errors. Full `npm test` passes (471).
- **Screens:** `quik1/spacing-all-sheets-390.png`, `spacing-all-sheets-320.png`, `spacing-withdraw-390.png`, `spacing-withdraw-step2-390.png`.

### Ledger: "Other loans" rows laid out in columns, and security headers
- **Status:** Live, 4 Dec 2026 10:04 SAST (Craig: "go"). Production deploy `dpl_ACuewqUDDhs9vWoKPLccVJ1rRDmh`.
- **Asked for:** "fix the layout" (screenshot of "Other loans for <client>"), and "improve the design and safety of the app and the ledger".
- **What changed:**
  - Each row is now fixed columns: reference, Lent, Instalments, Repaid or Left to pay, status. Every figure has a small label. On a phone the row is two lines.
  - The Ledger site now sends the same safety headers as Quik1: no framing by other sites, no content-type sniffing, strict referrer, camera/microphone/location off.
- **Where:** `ledger-src/patch62.txt`, `ledger-src/vercel.json`.
- **Tested:** 1280, 390 and 320 wide on sample data, no overflow, no page errors. Headers confirmed on the preview.
- **Screens:** `ledger/other-loans-layout-desktop-sample.png`, `ledger/other-loans-layout-phone-sample.png` (sample data).

### Quik1: shorter pop-ups, one close button that goes back
- **Status:** Live, 4 Dec 2026 (Craig: "push all changes to the ledger and quik1 app").
- **Asked for:** "reduce context in the app popups and make it direct with a close button that takes you to previous screen all the time".
- **What changed:**
  - Every pop-up has one round X, top right. It always goes to the screen before:
    - Statements or Status opened from another page go back to that page; from the dashboard, back to the dashboard.
    - Withdraw step 2 goes back to step 1; step 1 goes back to the dashboard.
    - Forgot PIN goes back to the PIN screen.
  - Tapping the blurred background does the same as the X.
  - In the withdraw pop-up the Back pill, the "Step 1 of 2" label and the logo are gone; the step name and progress bar stay.
  - Less text:
    - Statements: the intro line and the footer note are gone; the empty message is one short line.
    - Status: the third detail line on each step and the fixed bank note are gone.
    - Withdraw: "Up to R X. Paid into <bank>."
    - Forgot PIN: "EcoLoans will call you to reset it." Sent: "EcoLoans will call you with a temporary PIN."
- **Where:** `quik1/index.html`: `data-q-pop-x`, `data-q-flow-x`, `popPrev`, `onClosePanel`, `onFlowScrim`.
- **Tested:** 390x844 and 320x568, close goes to the right screen in every case, no page errors. `tests/quik1-popups.test.js`.
- **Screens:** `quik1/close-statements-390.png`, `close-tracker-390.png`, `close-amount-390.png`, `close-purpose-390.png`, `close-forgot-390.png`, `close-amount-320.png`.

### Quik1: Statements, withdrawal status and the withdraw steps open as pop-ups
- **Status:** Live, 4 Dec 2026 (Craig: "push all changes to the ledger and quik1 app").
- **Asked for:** "take the popup style to even the withdraw stages, statements".
- **What changed:**
  - Statements and the withdrawal status (tracker) open as a card over the blurred dashboard instead of a full page.
  - Withdraw step 1 (amount) and step 2 (what for) for a signed-in client open the same way. The dashboard stays behind them, blurred.
  - Tapping the blurred area closes the card. Back and the X still work as before.
- **Where:** `quik1/index.html`: `POP_SHEETS`, `withdrawPop()`, `[data-q-pop]` and `[data-q-flowpop]` styles.
- **Tested:** 390×844 and 320×568, no page errors. Full `npm test` passes.
- **Screens:**
  - `quik1/statements-popup.png`
  - `quik1/withdrawal-status-popup.png`
  - `quik1/withdraw-step1-popup.png`
  - `quik1/withdraw-step2-popup.png`
  - `quik1/withdraw-step1-popup-320.png`

### Ledger: Activity card on the Quik1 access page
- **Status:** Live, 4 Dec 2026 (Craig: "push all changes to the ledger and quik1 app").
- **Asked for:** "add a log card next to these cards to show who did wat and when".
- **What changed:**
  - A third card, "Activity", beside Clients and Access. For the chosen client it lists who did what and when: staff PIN sets, phone resets, client details changes, uploads, and client events from Quik1 (new phone, wrong PIN, PIN reset request, draw request).
  - Newest first, latest 40 entries. Client events are marked "Client" and requests needing action are amber.
  - Read-only: it reads the logbook with the signed-in staff session and writes nothing.
- **Where:** `ledger-src/q1log.js`. It is added to `quik1.html` at build time by `ledger-src/brand.mjs`.
- **Tested:**
  - Sample rows in a local page.
  - Real data, read-only, in Craig's signed-in browser, injected for one view only.
  - Preview build checked: `quik1.html` carries the card once; `sw.js` cache is `ledger-v2`.
- **Screen:** `ledger/quik1-access-activity-card-sample.png` (sample data).

### Quik1: Forgot PIN as a pop-up with a blurred background
- **Status:** Live, 4 Dec 2026 (Craig: "push all changes to the ledger and quik1 app").
- **Asked for:** "i preafer popup with blurred background".
- **What changed:**
  - Forgot PIN opens as a pop-up over the blurred PIN screen. On a new phone it has its own ID keypad.
  - X, tapping the background, or Escape closes it.
- **Screens:**
  - `quik1/forgot-pin-popup-known-phone.png`
  - `quik1/forgot-pin-popup-new-phone.png`
  - `quik1/forgot-pin-popup-sent-desktop.png`

### Quik1: PIN only on a known phone, and Forgot PIN to the Ledger
- **Status:** Live, 4 Dec 2026 (Craig: "push all changes to the ledger and quik1 app").
- **Asked for:** "the app should recognise a deviec that loged in before … use pin only and be able to send pin reset to ledger if they forget it".
- **What changed:**
  - A phone that signed in before opens on the PIN pad ("Welcome back, <first name>"). "Not <name>? Sign in with ID" switches to ID + PIN.
  - New phones still use ID + PIN. The server's trusted-phone and lockout rules are unchanged.
  - Forgot PIN posts to `/api/quik1/pin-reset`. It writes `QUIK1 PIN RESET REQUESTED` to the Ledger logbook. Nothing on the account changes: staff confirm it is the client, then set a temporary PIN.
  - Same reply whether or not the account exists. One logged request per client per day (keyed to the client id). 5 tries per network per 15 minutes.
- **Review fixes (Codex):**
  - On a shared phone, after "Sign in with ID", the reset uses the typed ID.
  - The daily limit is per client, not per name.
- **Where:**
  - `quik1/index.html`
  - `api/_lib/pin-reset.js`, `api/quik1.js` (route), `api/_lib/activity.js` (event name)
  - `tests/quik1-pin-reset.test.js`
- **Risk notes:**
  - Shared phones need only the PIN.
  - Staff must confirm identity before resetting a PIN (fraud, POPIA).
- **Screen:** `quik1/pin-only-known-phone.png`.

### Ledger: "Asked for a PIN reset" in the bell and activity log (patch61)
- **Status:** Live, 4 Dec 2026 (Craig: "push all changes to the ledger and quik1 app").
- **What changed:**
  - The bell shows "Asked for a PIN reset" with the reminder: "Call the number on file to confirm it is the client, then set a temporary PIN in Quik1 access."
- **Where:** `ledger-src/patch61.txt`.

### Ledger: the uploaded "The ledger" logo for all branding (patch60 + build step)
- **Status:** Live, 4 Dec 2026 (Craig: "push all changes to the ledger and quik1 app").
- **Asked for:** "use the logo we upoladed for all branding" / "the ledger logo".
- **What changed:**
  - The sign-in page uses the logo in the product list and in the picture caption. On phones the corner logo is hidden so it doesn't repeat.
  - The home-screen icon, install icons and favicon are built from the logo at deploy time. Before, they were the lime "L".
  - The Quik1 access and Assess page headers show the logo.
  - The service worker cache moves to `ledger-v2`, so installed phones get the new icons.
- **Where:**
  - `ledger-src/patch60.txt`
  - `ledger-src/brand.mjs` (runs after the build)
  - `ledger-src/vercel.json` (build command)
- **Screens:**
  - `ledger/sign-in-logo.jpg`
  - `ledger/app-icons.jpg`
  - `ledger/quik1-access-header-logo.png`
  - `ledger/assess-header-logo.png`

### Ledger: client form Save button, document uploads, progress colours (patch59)
- **Status:** Live, 4 Dec 2026 (Craig: "push all changes to the ledger and quik1 app").
- **Asked for:** a Save button on the application pages, payslip upload in Employment, payslip and bank statement uploads in Monthly budget with a tray, and a progress indicator that changes colour when a page is incomplete.
- **What changed:**
  - **Save:** on every step. It saves and stays on the step; the first Save creates the client.
  - **Employment:** payslip upload (1 needed).
  - **Monthly budget:** 3 payslips and 3 bank statements (NCA proof of income for 3 months, Craig's choice).
  - **Trays:** each file shows ✓, its name, the date and View.
  - **Step bar:** green when complete, amber when something is missing, with "Still missing: …".
  - **Green rules (Craig's default set):**
    - Personal: name, ID and phone.
    - Employment: status, employer, take-home pay and a payslip.
    - Budget: all 5 expenses plus the documents.
    - Banking: bank and account type.
- **Where:** `ledger-src/patch59.txt`.
- **Open:**
  - Clients added before 30 Nov are locked "View only", so they don't get the form.
  - Retention period for payslips and bank statements (POPIA).
- **Screens:**
  - `ledger/client-form-employment-payslip-desktop.png`
  - `ledger/client-form-budget-amber-phone.png`
  - `ledger/client-form-budget-complete-phone.png`

### Ledger: ID number field under Personal information (patch58)
- **Status:** Live, 4 Dec 2026 (Craig: "push all changes to the ledger and quik1 app").
- **Asked for:** "lets aDD ID filed for manual editing … under Personal information".
- **What changed:**
  - An ID number field, checked for 13 digits, a real date of birth and the check digit, and refused if it's a duplicate.
  - Saved through the server, so Quik1 ID sign-in works.
  - Only the last 4 digits are shown afterwards. The log records "ID number" without the number.
  - "Fill from application" fills it too.
- **Where:** `ledger-src/patch58.txt`.
- **Open:** whether locked pre-30 Nov clients get an ID-only edit.
- **Screen:** `ledger/client-form-id-number.png`.

---

## Earlier (live before 2026-12-04)

- **Quik1, PR #85 (live):**
  - The v5_2 design on every screen except sign-in.
  - The v5 header menu and bottom-bar hide/show.
  - Polish.
- **Quik1, PR #84 (live):**
  - Ubuntu as the only font.
  - Desktop preview in a phone frame.
  - The ID box uses the on-screen PIN pad.
  - The action row sits above the dock on short screens.
- **Quik1, PR #82 (live):**
  - The v5 home dashboard and Banking "coming soon".
  - Face ID pop-up and client activity log.
  - ID on the PIN pad.
- **Ledger, patch57 (live):** client activity bell, and an Activity log with a Who filter.
