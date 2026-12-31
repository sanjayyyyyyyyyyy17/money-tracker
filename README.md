# Money tracker

Tracks principal put into investments and lent to people, and what has come
back. Runs only on this computer.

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
`tracker.db`; the two do not sync.

### Lock

On first launch the app asks for a 4-digit PIN, and the data saved on the
phone is encrypted from then on. The app locks on every fresh launch, after
5 minutes away, and when you tap Lock. Repeated wrong PINs make you wait.

A 4-digit PIN keeps out someone who picks up your phone. It is not strong
enough to protect a copied backup file on its own, so keep backups somewhere
private.

Face ID unlock (iOS 18 or later) can be turned on after setup or in the
Security box. The PIN always works as well. With Face ID on, a forgotten PIN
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
`?v=` on every script and CSS URL in `docs/index.html`, so phones pick up the
new version.

This repository is personal: push only to the `sanjayyyyyyyyyyy17` account.
