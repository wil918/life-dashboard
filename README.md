# Personal dashboard

Plain HTML/CSS/JS, no build step. Data lives in your browser's localStorage (keys start with `dash.`).

## Run it
- Mac: double-click `start.command` (first time: right-click > Open, because it is an unsigned script), or
- Terminal: `python3 server.py`, then open http://localhost:8787

Use the server rather than opening index.html directly: it lets the page check which sites allow embedding,
and Twitch's embedded player needs the page to be served from `localhost`.

## The 3D homepage
The homepage is a room high above a sea of clouds. The dashboard is shown as holograms on the window glass.
It renders in real time with Three.js (bundled in `vendor/`, so it works offline):
- The sun and moon sit where they really are over London right now (the window faces south-west), so the sky moves through day, golden hour, twilight and night by itself.
- Drag anywhere outside the holograms to look around. Scroll to zoom. Press `C` to look straight ahead.
- Press `T` (or use the ⋯ menu) to run a whole day in 60 seconds. `?t=16:10` in the address previews a fixed time.
- The ⋯ menu also sets graphics quality (auto, high, low). The scene pauses while a site is open.
- `?flat` shows the plain page without the 3D scene.

The room is pre-rendered: it is modelled in Blender by `tools/build_room.py`, which bakes two lightmaps
(light from the sky through the window, and the room's lamps at night) into `assets/room/`. In the browser the
sky lightmap is tinted by the live sky colour and the lamps fade in at dusk, while direct sunlight, reflections,
the sky, clouds and holograms stay live. To change the room, edit the script and re-run it:
`pip install bpy numpy pillow pyoidn` then `python tools/build_room.py assets/room --samples 512` (about 30 minutes on 4 CPU cores).

Scene code lives in `scene/`: `sun.js` (sun/moon maths and sky colours), `sky.js`, `clouds.js`, `city.js`, `bakedRoom.js` (loads the baked room), `room.js` (simple fallback room), `main.js`.

## Layout
- `index.html`, `app.css`, `app.js`: homepage UI (clock, site tiles, embedded viewer)
- `scene/`, `vendor/three/`: the 3D window scene
- `shared/theme.css`, `shared/theme.js`: themes shared by every page (midnight, paper, dusk)
- `trackers/`: subscriptions, to-dos, series/manga
- `server.py`: static server + `/api/frame-check` (reads X-Frame-Options / CSP frame-ancestors)

## Homepage shortcuts
`/` search, `1`-`9` open a tile, `E` edit mode (drag tiles, Alt+Arrow to move, click to edit), `Esc` back home.

## Embedding
Sites open inside the dashboard when they allow it. Sites that send `X-Frame-Options` or a CSP
`frame-ancestors` rule open in a new tab instead (marked with ↗ on the tile). `twitch.tv/<channel>`,
Twitch video links and YouTube video/playlist links are turned into their official embed players,
so they play in the dashboard. Each site's "Opens" setting can override this.

## Mail (email digest, step 1)
Reads your Gmail and iCloud inboxes over IMAP, read-only (headers only; nothing is marked read, moved, sent or deleted).
- Add an inbox: `python3 mail/mailsvc.py add` (asks for provider, address, label and an app password, which goes to the macOS Keychain). Run once per address.
- `python3 mail/mailsvc.py list` / `sync` / `remove ADDRESS`
- While `server.py` runs it checks mail every 15 minutes. `/mail/` shows all recent mail and connected inboxes.
- Homepage widget: load `mail/mail.css` and `mail/widget.js`, then `MailWidget.mount(element, { limit: 8 })`.
- Cached headers live in `mail/data/mail.db` (kept 30 days); account list in `mail/accounts.json`. Both are git-ignored and never served.
- Tests: `python3 -m unittest mail/test_mailsvc.py`

## Mail digest (step 2)
A model running on this Mac sorts new mail into Needs a reply, Dates and deadlines, and Money.
- Install Ollama (ollama.com/download, or `brew install ollama`), open it, then run `ollama pull qwen3:14b` once (about 9 GB).
- After each sync, newsletters are skipped by rules; other new emails are read live (left unread) and the model stores only a short record: summary, date, amount. Email text is never saved.
- Card: `mail/digest.js`, `MailDigest.mount(element, { onOpen })`. API: `GET /api/mail/digest`, `POST /api/mail/digest/run`, `POST /api/mail/digest/dismiss?account=&uidvalidity=&uid=`.
- Different model or Ollama address: create `mail/digest.json` with `{"model": "...", "ollama_url": "http://127.0.0.1:11434"}`.
- Tests: `python3 -m unittest mail/test_digest.py`
