# Field Desk · setup

Field Desk is a private field notebook that runs in the browser and works offline. With Drive turned on, every note is also saved to a **Field Desk** folder in your Google Drive, so it survives a lost phone or a cleared browser and shows up on your other devices.

Setup takes about 20 minutes: put the app at a web address (1), make a Google sign-in ID (2), paste that ID into `config.js` (3), install on your phone (4).

Use a **personal** Google account for this, not your work one, so the notes stay yours.

---

## 1. Put the app online (GitHub Pages, free)

1. Sign in at github.com and create a new repository, e.g. `field-desk`. Public is fine: the code holds no notes and no secrets.
2. Upload every file in this folder (Add file → Upload files). Keep them at the top level of the repository.
3. Settings → Pages → Build and deployment: Source **Deploy from a branch**, Branch **main**, folder **/ (root)** → Save.
4. After a minute your app is at `https://YOUR-USERNAME.github.io/field-desk/`. Write down the part before `/field-desk`, e.g. `https://YOUR-USERNAME.github.io`. That is your *origin*.

Cloudflare Pages or Netlify work the same way if you prefer them. Any host that serves these files over HTTPS will do.

## 2. Make a Google sign-in ID

At console.cloud.google.com, signed in with the personal account:

1. **Create a project** (top bar project picker → New project), e.g. "Field Desk".
2. **Turn on the Drive API**: APIs & Services → Library → search "Google Drive API" → Enable.
3. **Set up sign-in** (labelled *OAuth consent screen* or *Google Auth Platform*, depending on the console version):
   - App name "Field Desk", your email as support and developer contact.
   - Audience / user type: **External**, publishing status **Testing**.
   - Test users: add your own Google address.
   - Scopes / Data access: add `.../auth/drive.file` ("See, edit, create and delete only the specific Google Drive files you use with this app"). That is the only permission Field Desk asks for.
4. **Create the client ID**: Credentials (or Clients) → Create credentials → OAuth client ID → Application type **Web application**.
   - Authorized JavaScript origins: your origin from step 1 (`https://YOUR-USERNAME.github.io`, no path, no trailing slash). Add `http://localhost:8000` too if you want to test on your computer.
   - No redirect URIs are needed.
5. Copy the client ID. It ends in `.apps.googleusercontent.com`.

Because the app stays in Testing, Google shows "Google hasn't verified this app" when you first connect. Choose Continue. That's expected for an app only you use.

## 3. Turn Drive on

Edit `config.js` in the repository (the pencil icon on GitHub):

```js
googleClientId: '1234-abc.apps.googleusercontent.com',
loginHint: 'you@gmail.com',   // optional: suggests the right account
```

Commit. Pages republishes in about a minute. The app picks up new versions by itself (see "Updating" below).

## 4. Install on iPhone

1. Open your app address in **Safari**.
2. Tap **Connect Drive** (top right) and sign in. Wait until the button reads **Synced**.
3. Share → **Add to Home Screen** → choose *Open as Web App* if offered.
4. Open it from the new icon once while online and wait for "Offline ready" at the bottom.

If signing in from the home-screen app misbehaves (iOS can be awkward with sign-in windows there), connect once in Safari, then reopen the icon.

## Moving notes from the old ChatGPT-hosted copy

Notes made at `field-desk.talbotsch.chatgpt.site` live only in that browser. In that copy, signed in with the account that owns it: **Archive & setup → Download all (.zip)**. In the new copy: **Archive & setup → Restore a Field Desk ZIP**. Restored notes upload to Drive on the next sync. Keep the ZIP as a backup.

---

## How sync works

- Notes save on the device first, so capture works with no signal. The top-right button shows the state: **Synced**, **3 to sync**, **Syncing…**, **⚠ Sync** (tap or hover for the error), **Sync** (sign-in expired, tap to refresh).
- Sync runs about a second after each save, when the app comes back to the screen, and when the connection returns. Google's sign-in lasts about an hour. After that, notes wait until you tap the button once.
- In Drive each note is a folder named `date title · id` holding `note.json` (full record), `note.md` (readable copy), and its photos and recordings. Attachments are uploaded once. Editing text doesn't send them again.
- Photos over 1.5 MB or 2400 px are saved as 2400 px JPEGs (set `keepFullPhotos: true` to keep originals).
- **Edited in two places at once?** The newer Drive version wins, and the other is kept as a separate note titled "Conflict copy · …". Nothing is discarded.
- Field Desk never deletes notes. A file removed from a note is moved to Drive's trash.
- **Disconnect this device** (Archive & setup) signs out and leaves notes on the device and in Drive.

### What the Drive permission means

`drive.file` lets the app see only files it created itself, nothing else in your Drive. One result: files you add to the Field Desk folder by other means (Drive website, Drive for desktop) are invisible to the app. They stay in Drive, but won't appear on your phone. A future desktop helper (e.g. one that transcribes voice memos) should write back through the same client ID so the app can see its output.

## Running on your computer

From this folder: `python3 -m http.server 8000`, then open http://localhost:8000 (use `localhost`, not 127.0.0.1, so Google sign-in matches the origin you registered). Each address keeps its own notes, so a local copy and the hosted copy only share notes through Drive.

## Updating

The app checks the network first for its own files and falls back to the saved copy when offline. Updates published to the host arrive on the next open, with no need to change version numbers. To force a clean cache, change `desk-v2` in `sw.js`.

## Files

| File | What it does |
|---|---|
| `index.html` | Layout and styles |
| `app.js` | Notes: list, capture, view, export and restore |
| `sync.js` | Google sign-in and Drive sync |
| `config.js` | Your settings (client ID) |
| `sw.js` | Offline cache |
| `zip.js` | JSZip 3.10.2 (MIT), used for ZIP export and restore |
| `manifest.webmanifest`, `*.png` | Home-screen install and icons |
