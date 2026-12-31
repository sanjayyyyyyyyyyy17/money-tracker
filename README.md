# Money tracker

Tracks principal put into investments and lent to people, and what has come
back. The Mac version runs only on this computer; the phone app also tracks
everyday spending.

## Run

    python3 server.py

Then open http://127.0.0.1:8000, or double-click `start.command` on macOS.
Stop with Ctrl+C. For another port:
`PORT=8765 python3 server.py`.

## Data and backup

Everything is stored in `tracker.db`, next to `server.py`. It stays there
across restarts and reboots.

To back up, stop the server and copy `tracker.db`.

## Phone app

`docs/` holds an offline version of the tracker that can be added to the
iPhone Home Screen. Its data lives only on the phone, separate from
`tracker.db`; the two do not sync. It follows the phone's light or dark
setting.

### Spending

Purchases are kept by month and category, apart from the money that is still
to come back. "Already paid" records one straight away. "Pay now" copies the
amount and opens Google Pay, PhonePe or Paytm. UPI apps report nothing back,
so the purchase waits, uncounted, until you say whether it went through.

A purchase can be split with friends. Your share counts as spending; each
friend's share is added to Coming back as money lent. With "All for them",
the whole amount is lent and nothing is added to your spending. With "A friend
paid for me", the purchase counts as your spending and as money you owe.
Deleting a purchase also deletes what is owed for it.

Things bought at least twice in the last 60 days show as buttons that fill in
the form. A purchase can repeat every week, month or year: it shows under
"Due now" when it falls due and is recorded only when you confirm it, and the
next one uses the last amount. Monthly limits can be set for everything and
for each category. Tapping Paid or Skip shows what was recorded, with an Undo.

### Coming back

Shows the principal still to come back, out of what was put out for the entries
that are still open. Each friend
has one line with the net of what they owe you and what you owe them. A
payment clears that friend's oldest entries first, and when you owe each other
the same, both sides are settled. A reminder opens WhatsApp with a message you
can change before sending it yourself.

Money lent or owed can be paid back in installments, every week or month, set
when you add it or later from its own screen. An installment shows under "Due
now" on its date and is recorded only when you tap Paid. Paying more or less
than planned is fine: the oldest installments are covered first, and the
reminder asks only for the next one.

Show QR on a friend's screen makes a UPI code with the amount filled in, for
them to scan. The code is made on the phone from the UPI ID saved in Settings.
UPI reports nothing back, so you record the payment yourself once it arrives.

A reminder can ask for any amount up to what is owed. With a UPI ID saved, it
carries a link to `pay.html`, which works without the app. On Android the link
brings up the phone's list of UPI apps. On an iPhone the page opens a "Pay
with" panel with a button for each app. The amount is filled in, and the page
also shows the code. The details are in the part of the link after `#`, which
is never sent to the site.

### Savings

A goal is something you are saving for: a name and how much you need. Add
money whenever you put some aside, or take it out again, and the goal's stick
fills up as far as you have saved. The app moves no money, it only keeps
count, and what you set aside is not counted as spending.

### Lock

The app opens on a landing page that shows no figures. On first launch it asks for a 4-digit PIN, and the data saved on the
phone is encrypted from then on. The app locks on every fresh launch, after
5 minutes away, and when you tap Lock. Repeated wrong PINs make you wait.

A 4-digit PIN keeps out someone who picks up your phone. It is not strong
enough to protect a copied backup file on its own, so keep backups somewhere
private.

Face ID unlock (iOS 18 or later) can be turned on after setup or in the
Security box. The app then asks for Face ID when it opens and, after two
failed tries, for the PIN. The PIN always works as well. With Face ID on, a forgotten PIN
can be replaced: unlock with Face ID and use Change PIN.

A forgotten PIN with no Face ID means the data and the encrypted backups
can't be recovered. The only way on is to erase everything and start over.

### Backups

Exported backups are encrypted with your PIN. To restore one you need the
PIN that was set when you exported it.

### Moving the Mac data

To move the Mac data to the phone:

1. Run `python3 tools/export_mac_data.py`. It writes
   `money-tracker-backup-from-mac.json` next to `server.py`.
2. AirDrop that file to the iPhone and choose Save to Files.
3. In the phone app, tap Import backup and pick the file. This replaces
   everything in the phone app.
4. Delete `money-tracker-backup-from-mac.json` (and remove it from the
   iPhone's Files) after importing, because it isn't encrypted.

Export a backup from the phone app regularly and keep it in Files or
iCloud Drive.

## Hosting and installing on the iPhone

`docs/` is published with GitHub Pages at
https://sanjayyyyyyyyyyy17.github.io/money-tracker/. Only the app's code is
there; entries are stored on the phone and never uploaded.

1. Open that address in Safari on the iPhone.
2. Tap Share, then Add to Home Screen.
3. Open the app from the Home Screen icon and import your backup there.
   The Home Screen app keeps its own data, separate from Safari tabs.

After changing anything in `docs/`, bump `VERSION` in `docs/sw.js` and the
`?v=` on every script and CSS URL in `docs/index.html`, the fonts in
`docs/app.css` and the art in `docs/app.js` and `docs/index.html`, so phones
pick up the new version. After changing a drawing in `docs/art`, run
`python3 design/dark_art.py` to write its dark copy.

This repository is personal: push only to the `sanjayyyyyyyyyyy17` account.
