# Going live on Netlify

Everything runs on Netlify: the website, the payment tool and the records. No Paystack or other payment app is used.

**What is in this folder** (everything here is needed, nothing else)
- `site/` the website (what visitors see). Your bank details go in `site/assets/config.js`.
- `netlify/` the website's own payment tool (`functions` and `lib`)
- `netlify.toml` and `package.json` settings Netlify reads
- `SETUP.md` this guide (not published)

**Updating later:** replace only the files that changed. Never replace `site/assets/config.js` with a fresh copy, because it holds your bank details.

**Preview first.** Open `kings-academy-open-me.html` (or any page in `site/`) from your phone or computer: it runs in *preview mode* and simulates payments. Real bookings only work once the folder is deployed to Netlify as below.

## How a booking works
1. The student picks a class, enters their details, and (Sunday) holds a slot for 10 minutes.
2. They send the money to your Kuda account.
3. Their bank's alert reaches your Kuda alert email. The tool reads it into the ledger every minute.
4. The student enters the **transaction ID** (session ID) and the name on the transfer.
5. The tool matches it, checks the amount, rejects duplicates, takes a slot, emails a receipt, and sends the student to your WhatsApp group.

Nothing private (WhatsApp, form or Jitsi link) is in the website files. The server gives them out only after a transfer is verified.

## 1. Put the folder on Netlify
Netlify needs to install the project's small libraries, so use one of these (dragging a folder onto Netlify Drop does **not** install them):

**A. Through GitHub (easiest in a browser)**
1. Create a free GitHub account and a new repository. Upload this whole folder's contents with "Add file > Upload files".
2. In Netlify: Add new project > Import an existing project > GitHub > pick the repository. Leave the settings as they are (`netlify.toml` already says what to do) and deploy.

**B. Netlify CLI (if you use a terminal)**: run `npm install -g netlify-cli`, then `netlify login`, then `netlify deploy --prod` inside this folder.

## 2. Set your private settings
In Netlify: Project configuration > Environment variables. Add these, then **redeploy** (Deploys > Trigger deploy):

| Name | What it is |
|---|---|
| `WHATSAPP_GROUP` | your WhatsApp group invite link (**required**) |
| `ADMIN_KEY` | a long password only you know (opens your Excel download) |
| `IMAP_HOST`, `IMAP_USER`, `IMAP_PASS` | the mailbox that receives your Kuda alerts. Gmail: `imap.gmail.com`, your address, an **App Password** |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` | how receipts are sent. Gmail: `smtp.gmail.com`, your address, the same App Password |
| `ADMIN_EMAIL` | your email, for alerts about refunds and unusual payments |
| `FORM_URL` | your Google Form (optional) |
| `JITSI_WEEKDAY`, `JITSI_SUNDAY` | backup links (optional; use a room name nobody can guess) |

Optional with defaults: `PRICE_SUNDAY` 1500, `PRICE_WEEKDAY` 16000, `CAP` 20, `MAX_AGE_HOURS` 72, `ALLOW_SOFT_MATCH` true, `SUNDAY_TIME`, `WEEKDAY_TIME`.

**Gmail App Password:** Google Account > Security > turn on 2-Step Verification > App passwords > create one. Use it for `IMAP_PASS` and `SMTP_PASS`. If your Kuda alerts go to another provider, forward them to this Gmail, or use that provider's IMAP/SMTP details (Microsoft mailboxes may need a different sign-in this tool does not support).

## 3. Your Kuda details on the website
Open `site/assets/config.js`, fill in `bank.number` and `bank.accountName`, and set the Sunday time. Keep `whatsappGroup` **empty**. Save and redeploy.

## 4. Test before you launch
1. In the Kuda app, make sure **email alerts for credits** are on and go to your Gmail.
2. Visit `https://YOUR-SITE.netlify.app/api?action=status&date=2026-10-11`. You should see `{"ok":true,...}`.
3. Send ₦1,500 from another account to your Kuda account. When the alert email arrives, visit `https://YOUR-SITE.netlify.app/admin/sync?key=YOUR_ADMIN_KEY` to read it now (it also happens every minute).
4. Open `https://YOUR-SITE.netlify.app/ledger.xlsx?key=YOUR_ADMIN_KEY`. In the **Transfers** tab you should see the amount, sender and transaction ID. **I could not see a real Kuda alert while building this, so check these fields.** If one is blank, tell me (or edit `PARSE` in `netlify/lib/parse.mjs`).
5. Book the Sunday class on the site, send that ID, and confirm you get the receipt email and the WhatsApp redirect.

## What is checked on every transfer
| Check | Result |
|---|---|
| Transaction ID matches one recorded transfer | verified; otherwise "not received yet" |
| Amount is at least the class price | otherwise "underpaid" (the transfer is not used up) |
| Transfer not already claimed | otherwise "duplicate"; you get an alert |
| Transfer is under 72 hours old | otherwise "too old" |
| Same email tried 10 wrong IDs in an hour | blocked for the hour |
| Class still has room | otherwise marked `OVER CAP - REFUND` and you are emailed |

If an alert has no transaction ID, the tool can match on **amount + sender name** (only when exactly one unclaimed transfer fits). An overpayment is accepted and flagged to you. A sender name that differs from the bank's is flagged, not blocked.

**Missed an alert?** Add the transfer yourself:
`https://YOUR-SITE.netlify.app/admin/add-transfer?key=YOUR_ADMIN_KEY&amount=1500&sender=Ada%20Obi&txn=THE_TRANSACTION_ID`

## Your Excel file
`https://YOUR-SITE.netlify.app/ledger.xlsx?key=YOUR_ADMIN_KEY` downloads the current records as Excel: **Paid**, **Transfers**, **Slots**, **Emails**. Bookmark it and keep the key private. Edit your downloaded copy only.

## Receipts
Every verified payment gets an email: class, time, amount, reference, WhatsApp link, form link, Jitsi link. If sending fails the payment still verifies, the student still sees their links on screen, and the tool retries every minute (up to 8 times). Free Gmail allows roughly 100 emails a day.

## Good to know
- **Slots are exact.** Each slot is its own record written only if free, so 25 people at once for 20 slots can never give out 21.
- **Hold expired?** A student who already sent the money can still verify while slots remain.
- **Scheduled reading only runs on the published (production) site.**
- **Abuse:** someone with a script could hold all the slots for 10 minutes at a time. If that ever happens, add a rate limit in Netlify's settings.
- **If alerts prove unreliable**, Kuda's business API (unique account number per payment) is the upgrade. It needs a Kuda Business account.

## Not tested here
I tested the tool's logic (56 checks, including many people acting at once; the tests are not included in this folder), the website against the tool over a real connection (18 checks), and the Excel files in Excel-compatible software. I could not run it on Netlify itself, read a real Kuda alert, or connect to your Gmail. Steps 4 and 5 above are how you confirm those.

## Logo and icons
`site/assets/logo.svg` is the crest; `logo-full.svg` adds the wordmark; icons and `site.webmanifest` are in `site/assets/icons/`.
