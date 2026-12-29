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

To review model changes before the slow bake, render quick previews instead:
`python tools/build_room.py /tmp/out --models [--night] [--shots mail,trackers,hifi,left-wide,right-wide]`.

The side walls hold the sub-pages. Links on the glass ("Open to-dos", "Open mail") fly the camera to them:
trackers on the steel pinboard (left wall), mail on a module of the Braun style hi-fi unit (right wall).
The page is loaded with `?wall=pinboard` or `?wall=braun`, drops its own background and is drawn straight onto
the lit surface (styles at the end of `shared/rams.css`, positions in `scene/walls.js`). Press Esc or "Window" to go back.
An email opened from the Digest or Inbox panel on the glass replaces the clock in the centre; the × or Esc closes it.

Scene code lives in `scene/`: `sun.js` (sun/moon maths and sky colours), `sky.js`, `clouds.js`, `city.js`, `bakedRoom.js` (loads the baked room), `walls.js` (wall pages and clock), `room.js` (simple fallback room), `main.js`.

### Idle fly-through
After 3 minutes with no input on the homepage (and nothing open: no section such as Explore or Forge, site, email, dialog, wall page or Sleep mode; the count starts again when you come back from one, or from another tab) the clock and date glide to the top right, the holograms fade, and the camera flies out through the window to glide over the clouds between towers. The towers are generated from the cell they stand in, so the city never repeats (`scene/flight.js`). Click the scene or press any key to come back; the buttons in the top right keep working. Turn it off in the ⋯ menu ("Fly over the city when idle"); `?idle=5` sets the delay in seconds for testing.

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

## Suggested tasks (step 5)
Dates in your emails (deadlines, appointments, bills to pay yourself) become suggested tasks. Press Add to put one on the shared to-do list, Edit to change it first, or × to dismiss it. Add and × can both be undone.
- They show on the homepage glass, the Mail page and the To-do tab. Adding needs the fashion tool running, since it owns the task list.
- After each sync, `mail/suggest.py` reads new mail with the same local model as the digest. The first run looks back 14 days. Newsletters are skipped unless the subject sounds like a booking or deadline.
- Each date is checked against the email's own words. A date that isn't in the email is dropped, and an ambiguous one ("next Friday") says "Check the date".
- Only the short suggestion is stored, never the email text. A task you add carries its title, date and which inbox it came from.
- API: `GET /api/mail/suggestions`, `POST /api/mail/suggestions/accept|dismiss|undo` with `{"id"}` (accept also takes `title`, `date`, `category`).
- Tests: `python3 -m unittest mail/test_suggest.py`. To see how the real model does on made-up emails: `python3 mail/try_suggest.py`.

## Outlook and draft replies (steps 3 and 6)
- Outlook signs in with Microsoft (no password). One-time app registration: see the top of `mail/outlook.py`, then `python3 mail/mailsvc.py add` and choose `outlook`.
- "Draft reply" on any open email: the local model suggests a reply, you edit it, and "Save to Drafts" puts it in that inbox's Drafts folder. Nothing is ever sent from the dashboard.
- Optional in `mail/digest.json`: `"my_name": "..."` (sign-off) and `"reply_tone": "friendly, brief"`.
- Tests: `python3 -m unittest mail/test_outlook_drafts.py`

## Subscriptions from email (step 7)
The Subscriptions tab on the trackers page suggests subscriptions found in your receipts, renewals and free trials. Add one, or dismiss it.
- New mail is checked after each sync. "Look through the past year" searches every Gmail and iCloud account (archived mail too) for receipt and renewal subjects and reads up to 250 of them; press it again to carry on. It takes a few seconds per email, and Outlook is only covered for new mail.
- The model on this Mac reads each email. Only the name, amount, billing period, dates and subject line are kept, in `mail/data/mail.db`.
- An amount is only used if that number is written in the email. If the price, period or date is missing, or the price is in another currency, "Check and add" asks you for it.
- A subscription drops off the list if it was cancelled or its emails stopped.
- Try the real model on made-up emails: `python3 mail/try_subscriptions.py`. Tests: `python3 -m unittest mail/test_subscriptions.py`.

## Mail alerts

Mark a sender important (open one of their emails and choose "Mark sender important", or add an address or a whole `@domain` in the Alerts card on the Mail page) and your Mac shows a notification when they email. Mail is checked every 5 minutes while `server.py` runs, and each email notifies once. At 8:00, 13:00 and 18:00 a digest notification sums up what needs a reply, upcoming dates and money items, and is skipped when there's nothing.

The first time, macOS may ask to allow notifications (they come from Script Editor). To open the email by clicking its notification, install terminal-notifier: `brew install terminal-notifier`, then restart `server.py`. Optional keys in `mail/digest.json`: `"alerts": false` turns them off, and `"digest_times": ["08:00", "13:00", "18:00"]` changes the times. Code: `mail/alerts.py`, tests: `python3 -m unittest mail/test_alerts.py`.

## Assistant (chat with a local model)
`/assistant/` (and "Ask" on the homepage glass) is a chat with a model running on this Mac through Ollama (default qwen3:14b).
- It looks things up by itself: the mail digest, cached mail headers (last 30 days), the text of one email
  (fetched live, not saved), your tasks and timetable (shared with the fashion tool, via `/api/fashion/*`),
  and subscriptions, series and saved sites (sent from the browser's localStorage with each message).
- Fashion: it searches the fashion tool's archive and projects by title, tags and description (read-only, the
  same matching as the Archive page; the tool's CLIP search is never used) and can offer to open a project.
- Morning brief: ask for one, or it runs by itself the first time the panel opens each day before noon
  (turn that off with localStorage `dash.assistant.autobrief` = `off`). It covers today's timetable, tasks due
  in the next 3 days, mail and messages needing a reply, watchlist prices (`dash.stocks`) and IBKR holdings if connected.
- Messages: it reads recent iMessage and SMS conversations from the Messages app, read-only (`assistant/imessage.py`
  opens `~/Library/Messages/chat.db` in SQLite read-only mode; nothing is copied or kept, and nothing can be sent).
  macOS needs Full Disk Access for the app running the server: System Settings > Privacy & Security >
  Full Disk Access > Terminal, then restart the dashboard. Contact names come from Contacts if readable.
- It only *suggests* changes. Each is a card with Confirm / Not now; nothing happens until you confirm.
  Allowed: add a task, tick one off, set series progress, save a reply in that inbox's Drafts folder (through
  `mail/drafts.py`, never sent), open a saved site, open an app from an allowed list.
- Speed: replies stream in as they are written; the model is loaded when the panel opens and kept loaded for
  30 minutes; the system prompt stays identical between messages so Ollama can reuse its cache. Pick a smaller,
  faster model (for example `ollama pull qwen3:8b`) from the menu next to the name.
- Settings in `assistant/assistant.json` (git-ignored): `model`, `apps`, `keep_alive`, `num_ctx`, `ollama_url`.
- Chat history is kept per browser session only (sessionStorage).
- Embed it: load `assistant/panel.css` and `assistant/panel.js`, then `AssistantPanel.mount(el, { onOpenSite })`.
  Restyle it by overriding the `--asst-*` CSS variables.
- Instagram: only notification previews (sender and first line), read from macOS Notification Centre when iPhone
  notifications are mirrored to this Mac (`assistant/notifications.py`, read-only). Same Full Disk Access; some
  macOS versions may still refuse the file. Check with `python3 assistant/notifications.py check`.
- Voice: hold the right Option key (anywhere on the homepage) or click the mic, speak, let go. Speech is turned
  into text on this Mac by Whisper (MLX, `mlx-community/whisper-large-v3-turbo`) in a helper process
  (`assistant/voice.py`, `assistant/stt_worker.py`); the recording is deleted straight after. Replies to spoken
  questions are read aloud with the Mac's own voices (turn off: localStorage `dash.assistant.speak` = `off`).
  Actions still need a click on Confirm. Set up once: `python3 assistant/voice.py setup` (own venv in
  `assistant/.voice-venv`, about 1.6 GB model download), then restart the dashboard.
- Tests: `python3 -m unittest assistant/test_assistant.py assistant/test_imessage.py assistant/test_notifications.py assistant/test_voice.py`

## Shared tasks and timetable
Tasks, categories and the timetable live in the fashion reference tool (run it as usual on port 5050). The dashboard reaches them through `/api/fashion/*` (see `fashion_proxy.py`), which forwards only task, category, timetable and schedule routes. Every route that calls an AI model is blocked, and timetable imports always skip the model.
- Needs the Referencetool branch `claude/task-categories` (categories + `?no_model=1` import).
- `GET /api/fashion/tasks?category=Money`, `POST /api/fashion/tasks` with `{"title", "deadline", "categories": ["University"]}`, `PUT /api/fashion/tasks/<id>`, `GET /api/fashion/categories`, `POST /api/fashion/commitments/import` (multipart field `file`, an .ics).

## Archive and projects (from the fashion reference tool)
`/fashion/` shows the fashion tool's Archive (every reference, filtered by folder name across projects, by research or own work, by type and by text) and its Projects (each project's folders, deliverables and references). Click a plate to see it large; arrow keys step through.
- Read-only. It goes through the same proxy as the shared tasks (`fashion_proxy.py`), so the fashion tool must be running on 127.0.0.1:5050.
- No AI: a text search in the fashion tool loads CLIP, so the proxy drops `?q=` and the page filters title, tags and description itself.
- "Open tool" and "Open project" open the fashion tool itself in a new tab.
- Tests: `python3 -m unittest test_fashion_proxy.py`

### Starting the fashion tool with the dashboard
`server.py` (and so `start.command`) also starts the fashion reference tool in the background, in its light mode (`app.py --light`, on the tool's branch `claude/dashboard-light-start` until merged): the archive, projects, moodboard and tasks are served straight away, but no browser opens and the image model and capture queue stay unloaded until you open the tool itself ("Open tool"). It stops when the dashboard stops.
- No browser tab opens for the tool, even on a build of it without the light mode: it is started with `BROWSER=true`, so its own "open a tab" call does nothing.
- Looks for the tool in `~/Desktop/Code Projects/fashion-reference-tool`, then `~/Desktop/fashion-reference-tool` (or `FASHION_TOOL_DIR`) and uses its `venv/` if there is one. Output goes to `fashion-tool.log`.
- If the tool is already running, it is left alone. `FASHION_TOOL_AUTOSTART=0` turns this off.

### Moodboard (a project's canvas on a steel sheet)
The canvas of a project you choose, pinned to the steel sheet leant against the room's wall: images as taped prints, simple text as sticky notes, filled shapes as paper scraps, a portfolio spread as its first page. Widgets and connecting lines are left off. Read-only.
- In the room every piece is a live, lit mesh (`fashion/paper-board.js`): it takes the room's light, curls slightly and casts a shadow on the steel. Only the sheet is baked, so changing project just rebuilds the paper. The choice is remembered in `dash.board.project`.
- `fashion/board.html` is the same board as a flat page (`?project=<id>` to pick one); `fashion/board-preview.html` is a test bench for the lit paper (`?t=day|dusk|night`).
- The layout, shared by both, is `fashion/board-layout.js`.

## Markets (stocks and ETFs)
`/stocks/` shows a watchlist with today's move, a price chart (1D to 5Y, hover for the price on any day) and headlines for the selected ticker or the whole watchlist.
- Data: Yahoo Finance's public chart and search endpoints through `/api/stocks/*` (`stocks/stocksvc.py`). No account or key. Prices are delayed (about 15 minutes for most exchanges). The endpoints are unofficial, so if Yahoo changes them the page says so instead of breaking.
- London tickers end in `.L` (e.g. `VUSA.L`); prices quoted in pence are shown in pounds.
- Add tickers by name or symbol in the box at the top; "Edit" to remove or drag to reorder. The list is kept in localStorage `dash.stocks`.
- Tests: `python3 -m unittest stocks/test_stocksvc.py`

### Interactive Brokers holdings (read-only)
"Holdings" in the left column shows your IBKR positions: value, unrealised profit/loss against IBKR's cost basis, and live prices from Yahoo where the ticker maps across (`stocks/ibkr.py`).
- Setup (once): in IBKR's Client Portal, Performance & Reports → Flex Queries, create an Activity Flex Query with only Open Positions (Summary, all fields), format XML, period Last Business Day. Then Flex Web Service Configuration → turn it on and generate a token. Paste the Query ID and token in Holdings → Set up.
- The token only fetches Flex reports: it can't trade, move money or change the account. It is saved in `stocks/ibkr.json` (git-ignored, readable only by you, never sent to the browser). Positions are cached in `stocks/data/positions.json`.
- The page syncs by itself when the last report is over 12 hours old, or press Sync. IBKR tokens expire; when one does, Holdings shows IBKR's message and you generate a new one.
- No token: run the Flex Query by hand, download it (XML or CSV) and use "Load a report file…".
- Tests: `python3 -m unittest stocks/test_ibkr.py`

### Average down
When the selected chart is a holding below your average cost, an "Average down" panel under the chart shows the loss and works out how many more shares, bought at a price you choose (today's by default), bring your average down to a target price, so you're even if it recovers that far. It also shows the new average for any number of extra shares. Uses IBKR's cost basis; commissions and currency moves aren't included (`stocks/dca.js`, tests: `node stocks/test_dca.js`).

## Forge (a small idle game)
"Forge →" on the glass opens `forge/` over the homepage; the 3D room stops rendering while it is open, and the game is unloaded when you close it (Esc or "Window").
- Each weapon starts at the workbench: spend build points on modules from the shop (one head, then grips and cores), up to your slot count (3 to start). Each module adds stats, and its price in points follows its stats. The build locks when you forge it.
- Fight waves; scrap from kills upgrades each module. If a wave's timer runs out the weapon has stalled: you drop back a wave and farm until you upgrade.
- Enhance risks scrap on the whole weapon's grade (+N, more damage per grade). The odds are shown before each attempt: above +2 it can slip back a grade, and from +10 it can crack down to half.
- From wave 25 you can retire the weapon to the rack for marks, spent on perks: extra slots, more build points, and a permanent damage and scrap bonus.
- Tap the arena or press Space to strike; `1`-`9` upgrade a module; `E` enhances; `P` toggles Advance.
- The local model (the same Ollama model as the assistant) names a weapon and gives it one small temper trait, only when you forge or rename it. Never during play. If Ollama is off, the game names it itself.
- Light on the Mac: one 2D canvas drawn at most 30 times a second, nothing runs while the tab or page is hidden, and time away (up to 8 hours) is settled in one step when you come back. Saved in localStorage (`dash.forge`).
- Rules are in `forge/core.js` (no DOM). Tests: `node forge/test_core.mjs` and `python3 -m unittest forge/test_forgesvc.py`.

## Food and gym planner
"Food & gym →" on the glass flies to a white enamel planner board on the left wall, towards the back (`food/`). It plans one week at a time, Sunday to Saturday, from the Food project's plans.
- **Import first.** In Library, pick `food-export.json` and `food-export-extras.json` (from the Food project) together. Or drop both files into `food/`: the page loads them by itself. They hold personal data, so git ignores them.
- **Normal or busy.** The switch at the top picks the plan for the week. Busy sets work Mon to Fri, 10:00 to 20:00 at least (start earlier or finish later if you like, never shorter), and switches to the busy food plan (one big Sunday cook) and the two 40-minute gym sessions.
- **Meals.** Each day shows breakfast, lunch, dinner and snacks from the plan. Swap any of them; a swapped dish that needs a batch the plan doesn't cook adds that batch to Sunday's cook. "Back to the plan" undoes the swaps.
- **Shopping.** Every cooked recipe in full plus one serving of each fresh dish, scaled ×1.4 (normal) or ×1.45 (busy) like the Food project. With the extras file, items go to Lidl (Saturday big shop), Sainsbury's (what Lidl doesn't stock) or a Wednesday Co-op top-up (fresh things first eaten Thursday on), with pack counts and rough prices. Lemon and spices that only a recipe's method mentions are added too (`withMethodItems` in presets.js). Cupboard staples come last, to check. "Make shopping a task" puts each trip in your to-dos with the list, due that day.
- **Gym.** Sessions keep their order (Upper A, Lower A, Upper B, Lower B), never two lower days back to back, and go where the gym is quietest around your timetable, work and cooking, with 15 minutes' travel each way. The crowd pattern is a typical gym's (quiet before 7:30, after 20:30 and on weekday early afternoons), not measured at yours. Click a session to see its exercises.
- **Cooking** follows the plan's cook days: weekends from 15:00, weekdays before dinner, or straight after work on a busy week. Click a cook to see the recipes and methods.
- **Send week to timetable** writes gym (with travel), cooking and work into the fashion tool's timetable (source `dashboard-food`), so its task scheduler plans around them. Sending again replaces the week's entries. Needs the fashion tool running.
- Saved in localStorage (`dash.food`). Logic in `food/planner.js` (no DOM). Tests: `node food/test_planner.mjs`.
- The board, rails, light bar, shelf with jars and the kettlebell are modelled in `tools/build_room.py` (preview: `--models --shots food,food-wide`). Until the room is baked again, the page shows on the bare wall.

### Week presets

Food at the top picks the week's food plan: the Food project's normal and busy weeks, plus two term weeks (`food/presets.js`). Term weeks keep weekday breakfasts to overnight oats or a 6 minute porridge, and pack weekday lunches that are either fine cold or made for a microwave; the meal cards mark them, and the Tonight panel says what to pack. Portions are scaled to the Food project's kcal target. Auto picks busy on a busy week, term in term time, else normal. Changing the preset clears that week's swaps.

### Shopping in whole packs

With the extras file, every item is bought in whole store packs (Co-op's for Co-op, otherwise Sainsbury's sizes and prices, which the Food project notes Lidl matches; marked * on Lidl lines), and the totals come from those packs. Spare from packs that keep (not perishable, or two weeks or more) comes off the following weeks' lists ("Already in"), following the weeks you shopped from here. Spare that won't keep is used this week: recipes use more of it, up to 1.5 times, so the pack is finished. The recipe card, the cook, the phone page, the calendar notes and the macros all show those amounts, also after the item is ticked off. Recipes with fresh meat or fish also say when to cook or freeze it by (shop day plus how long it keeps; the pack's use-by date wins). For what's still over, "Use it up" suggests single meal swaps, at similar calories, that leave less over.

### Missed meals

The × on a meal marks it missed (ate out, or something else). Before the shop it simply isn't bought, and the batches it would have used are made smaller. "Got the shopping" fixes the list to what you bought (anything the plan needs later shows as "Still to get"); after that a missed meal leaves its food spare, and for cooked or batch dishes "Eat it later in the week" moves that slot's meals on a day, so only the last one is spare (freeze it). ↺ puts a meal back.

### Starting the cooking part way through a week

Under the meals, "Start cooking today" (or the From day picker) starts the week's food on that day: the days before are off the plan, the cooks before move to that day (after a shop that same day), and each batch is made only for the portions the days left eat, so nothing runs into next week. After 8 pm it starts tomorrow. No Co-op top-up when the shop is midweek anyway.

### Water, laundry and bins

`food/chores.js`. Water: litres a day (more on gym days) against what you can carry (12 kg by default); the big shop and the Co-op top-up take what fits next to the food, and short water runs (Co-op by default, the closest) cover the rest, placed on the way back from something where they can. Pack sizes and prices are in `WATER_PRODUCTS`. Laundry: every other week (Laundry switch at the top moves the cycle); three trips (in, to the dryer, out) with wash 50 and dry 60 minutes, a limit on how long it sits (shorter at busy laundry times), lined up with heading out or coming back. A busy week does it on Sunday. Bins go down once a week, with a laundry trip or on the way out.

### The Gym Group and Cronometer

- **The Gym Group**: in Library, connect with your Gym Group email and PIN. The login is checked with The Gym Group, then kept in `fitness/gymgroup.json` (only on this Mac, git-ignored). The page shows the live headcount, ticks off gym sessions you actually went to, and the server samples your gym every 15 minutes (06:00-23:00) while it runs. Once an hour of the week has 3 readings, gym slots are picked from your gym's own numbers instead of the typical curve. This uses the unofficial API behind the Gym Group app, so it can stop working if they change it.
- **Cronometer**: Cronometer writes to Apple Health. Install Health Auto Export on the iPhone, add an automation that exports Dietary Energy, Protein, Carbohydrates, Total Fat and Fiber as JSON, daily, to an iCloud Drive folder, and paste that folder's path (as seen on the Mac) in Library > Cronometer. Or load Cronometer's Daily Nutrition CSV there. What you ate shows under each day against the Food project's targets.


### What you really ate

`food/log.js` (the sums, no DOM), `food/log-ui.js` (the sheets), `fitness/foodlog.py` (the store, `fitness/food-log.json`, git-ignored). Works on the planner and the phone page, and the phone can log offline.

- **Something else.** "Log" next to a meal on the phone, or "What did you have?" after an × on the planner: pick from what you had before, typical portions (estimates), your recipes, or the extras file's fast food, drinks and ingredients by weight, or enter the numbers. "Had it" takes a portion size. The planned meal then counts as missed, so cooks, the list and spare food follow. Meals you don't touch count as eaten as planned.
- **Fast food.** `food/fast-food.js` has UK McDonald's, KFC and Taco Bell items from their own nutrition tables (sources and dates at the top) and high-protein orders. For a lunch or dinner, the two per chain nearest to the planned meal come first; search a chain's name for everything. An order goes in as separate items.
- **Real amounts.** "Cooking it? Enter your amounts" on a recipe: one box per ingredient, blank means the recipe's amount (whole packs included), and how many portions it made. A batch's amounts apply to every meal made from it for 10 days; a fresh dish's only to that day. The change is worked out from the label values, so an ingredient without any (lemon) changes nothing.
- **The gap.** The last seven days against the plan (not a flat daily target: plan days differ on purpose). When it's over 150 kcal or 10 g protein, up to three things to have next that close it, at most 30% of a day's target at once.
- Tests: `node food/test_log.mjs`, `python3 fitness/test_foodlog.py`.

### On the phone

- **Reminders and Calendar.** "Send to phone" on the planner puts the shopping list in a Reminders list (default "Shopping") and the week in a calendar (default "Food & gym"): gym, cooks with their recipes and amounts, shops, chores, lessons, and an all-day entry with each day's meals. Both sync to the iPhone through iCloud. A resend replaces only what the planner made (tagged "[dashboard food]"). The first send asks macOS for permission to use Reminders and Calendar. `fitness/phonesync.py`, `POST /api/phone/send`.
- **Phone page.** `food/phone.html`: today, the week, a shopping list you can tick, and the whole recipe library, searchable by name or ingredient; ticks come back to the Mac page. The Mac page keeps a snapshot in `fitness/phone-snapshot.json` (git-ignored). To reach it, install Tailscale on the Mac and the iPhone, run `tailscale serve --bg 8787` on the Mac once, and open `https://<mac>.<tailnet>.ts.net/food/phone`. Requests that come through Tailscale reach only that page, its files (`PHONE_FILES` in `server.py`), `/api/phone/snapshot`, `/api/phone/log`, `/api/phone/ideas` and `POST /api/phone/have`; everything else answers 404 (`server.py`, `_phone_gate`).
- **The diary.** The Today tab (`food/diary.js`) is the day on one page: calories eaten and left, protein, carbs, fat and fibre, then each meal with what's in it. Tick a planned meal when you've had it (breakfast counts by itself after 11:00, lunch after 16:00, everything once the day is over), untick it if you didn't, "+" adds to a meal, and "Scan barcode" and "Add food" stay at the bottom. Added food goes in instead of the planned meal or as well as it. The arrows go back to earlier days. Carbs and fat targets are worked out from the calorie and protein ones (30% of calories from fat).
- **As an app, without the Mac.** Open the page in Safari while connected, Share > Add to Home Screen, then open it from the icon once while still connected (iOS gives the icon its own storage). From then on `food/phone-sw.js` opens it from the phone's copy. The phone keeps this week and the next, the recipes, the lists and the log; ticks and log entries wait on the phone and are sent when the Mac answers (on opening the app, and every minute while it's on screen). The line under the tabs says when it last synced and what's waiting. A file the page needs must be in `PHONE_FILES`; any change to one updates the phone's copy the next time it connects.
- **Ideas.** The Ideas tab (`food/ideas-ui.js`, `food/ideas.js`) keeps things you come across: paste a video's link, write what you like and what you could use it for, and tick the projects, interests or your own groups it's for. Search it, or pick a group, while you're working on something. An idea can be developed there, or made into a project. They are Explore's own ideas (`explore/phoneideas.py`, `/api/phone/ideas`), so they show on the map in Explore. Works offline like the log: ideas wait on the phone until the Mac answers, and a half-written one is kept if the app closes. Through Tailscale only the ideas and the names of interests and projects are readable, nothing else of Explore. Tests: `node food/test_ideas.mjs`.
- **Barcodes.** "Scan a barcode" in the log on the phone (`food/scan.js`; Safari has no barcode reader of its own, so `vendor/zxing-wasm` does it on the phone). The number goes from the phone straight to [Open Food Facts](https://world.openfoodfacts.org) (`food/products.js`; free, ODbL, filled in by volunteers, so some packs are missing or wrong). A missing one is typed in once from the pack. Products used before work without internet. Tests: `node food/test_products.mjs`.

## Sleep mode

The moon button (or `Z`) on the homepage. The room lamps go down to a glow, the picture dims,
the to-dos, mail, charts and wall screens leave, and the window keeps only the clock.
It then asks about music (plays your sleep playlist in Spotify and stops it after a timer,
fading out over the last minute, with `caffeinate -i` keeping the Mac awake until then) and
about an alarm (at the time, the Mac's volume is set and your wake playlist plays, or a Mac
sound loops for 10 minutes; `caffeinate -i` keeps the Mac awake until it rings, so leave it
plugged in with the lid open). You can set several alarms, as clock times or "in 8 hours". If Stop isn't pressed, an alarm rings again every 5 minutes for an hour. Presets (Settings › Presets, e.g. Uni days, Weekend) hold the sleep and wake playlists, sleep timer, alarm volume and alarm list, and are picked at the top of the music prompt. Settings: sleep/sleep.json (git-ignored). Server side: sleep/sleepsvc.py,
background jobs: sleep/runner.py. The first time, macOS asks to let the Terminal control Spotify.
Alarms ring at full volume by default: the Mac's volume, Spotify's, and an external monitor's own speakers, which macOS can't control, set over DDC with [m1ddc](https://github.com/waydabber/m1ddc) (`brew install m1ddc`; works only if the monitor accepts DDC volume, and Settings shows whether it does). 

## Vision (the ideal life, as a reel and daily goals)

`Vision →` on the glass opens `vision/`: one distilled lifestyle written in the present tense,
split into chapters (Sea, Body, Ritual, Studio, Work, Write, Mind, Evening, Home), and a
goals list. The reel (`vision/reel.js`) plays the chapters' lines one at a time over each
chapter's pictures and clips:

- **Sleep mode:** once the music and alarm prompts are done, it plays once, slow and dim
  (switch off under Reel › Plays by itself; the alarm reel has its own switch there).
  "Vision" under the clock plays it again.
- **Alarm:** it loops, bright, while the alarm rings, with the sum that stops it at the foot.
  Once the alarm stops it turns into the morning page: the goals, and a box to write them out
  in your own words. One entry per day; the Today tab shows the streak and the last days.

Add pictures or clips by dropping them on a chapter in the Reel tab, or put files straight
into `vision/media/<chapter id>/` (jpg, png, webp, gif, mp4, mov, webm). Each chapter lists
shots to look for, linked to a Pexels search. `python3 vision/fetch_clips.py` downloads the 40 chosen Pexels clips
(`vision/clips.json`) into the chapters. Edits, entries and media stay on this Mac
(`vision/data/`, `vision/media/`, git-ignored). Tests: `python3 vision/test_vision.py`.

## Weather and layers

Under the greeting on the main hologram: the temperature, what it feels like, the sky, and
how many layers to wear (the bars show the count). The advice goes by the coldest it will
feel over the next 10 hours, makes the outer layer waterproof when rain is likely, and adds
scarf and gloves below 4°, or a layer you can take off when the day warms up a lot.
Data comes from Open-Meteo (free, no key) through `/api/weather`, cached for 10 minutes
(`weather/weathersvc.py`). The place is London, like the sky; to change it, create
`weather/settings.json` with `{"name": "Paris", "lat": 48.86, "lon": 2.35}`. The assistant
can answer "what should I wear?" (`get_weather`), and the morning brief includes it.
Tests: `python3 -m unittest weather/test_weathersvc.py`.

## Hi-fi: Spotify now playing

When Spotify is playing (or paused) on the Mac, the tape deck in the hi-fi unit turns into a
now-playing display: cover, title, artist, progress and ⏮ ⏯ ⏭ keys. The cover's colour
lights the wall and floor around it, softly by day and more at night. It reads Spotify through
AppleScript (`hifi/hifisvc.py`, routes `/api/hifi/now|art|playpause|next|previous`) and never
opens Spotify itself; with Spotify closed the deck looks as modelled. The first time, macOS
asks whether Terminal (or Python) may control Spotify: allow it in System Settings →
Privacy & Security → Automation.

## Explore (interests, ideas, projects, learning, practice)

"Explore →" on the glass opens `explore/` over the homepage (like Forge; the 3D room pauses while it's open, Esc or "Window" closes it). It also works on its own at http://localhost:8787/explore/.
It is for pursuing interests without turning them into obligations: easier to start, easier to continue, easier to learn from doing.

The look: white lists and pages, black behind images, one plain sans in one weight and two sizes, no colour but the work's own. The main pages run along the top edge; the clock, the running session and today's free time along the bottom. Esc closes what is open, then goes back to the list, then to the room.

- **Projects** (the first page): one row each with the next task, beside the image of the project you point at (the largest one; without images, its stages as text). ↑/↓ and Enter work too. *New project* and *Shape one with the companion* sit by the title. A project opens on **Plan**, **Canvas** or **Journal**, whichever you left it on. The line above has the one next step and its Start button. Plan: stages and tasks to edit and reorder (click a task to open it; drag, Alt+↑/↓ or Move up/down), dependencies, references, and the project's facts at the side, with pause, portfolio and the rest under *More about this project*. Journal: notes, images and sessions by date. Images open full screen from the canvas or the journal (`viewer.js`).
- **Interests**: the seven starting interests (editable, archivable, tags, topics that become skills with one click).
- **Ideas**: each opens to its original thought, a developed version, notes and the companion's prompts; ideas only become projects when you press *Make it a project*. Quick capture anywhere: `Add idea` or `N` (a link in what you type becomes the idea's link).
  The page is a **map** (`idea-map.js`): each idea beside the projects, interests and tags it could be used for, joined by lines, with a picture when the link is a YouTube video (loaded from YouTube). Point at anything to bring out what it's joined to, click to open it (a click on a tag keeps it lit), drag to pan, scroll to zoom. The same ideas always land in the same places. Ideas joined to nothing wait underneath. *List* is the plain list.
  Beside it is **the model's map** (`ideasort.py`): the assistant's local model reads each idea and what its video shows, sorts them into categories it comes up with, and joins ideas it thinks go together; point at one to read why. It isn't told your projects, interests or tags, and nothing of yours is changed. Pointing at an idea lights it on both maps. It sorts by itself when ideas were added or changed, in the same quiet moments as the videos and after them, and keeps the names of categories that still fit. *Sort again* does it now; *Start afresh* forgets the earlier categories. *Both maps*, *Your map*, *The model's map* and *List* are at the top. To see what it makes of your ideas without saving: `python3 explore/ideasort.py`. `"idea_sort": false` in `assistant/assistant.json` stops the automatic part.
  *Use it in* on an idea, or *Ideas to use* on a project's Plan, keeps an idea with a project without turning it into one; they also turn up first in the project canvas's Add panel. Ideas are noted on the phone too, see "On the phone".
  **In the video**: when an idea links to a video (YouTube, TikTok, Instagram, Vimeo or a video file; other links are only looked at when you ask), the models on this Mac write up what it shows: the technique, the steps with their times, what it uses, and what isn't clear from it. It shows on the idea here and on the phone, where search finds it too, and the companion can read it. `ideavideos.py` reads the captions, or listens with the assistant's Whisper when there are none, looks at 6 to 16 stills with `qwen3-vl:8b-instruct`, then the assistant's own model writes it up; the two models take turns in memory. The video and stills are deleted afterwards. It works through waiting videos by itself while the dashboard is open and the Mac has gone two minutes without keyboard or mouse, with no film or call keeping the screen on and nobody using the assistant; it pauses between stills when you come back. *Analyse the video now* on an idea (here or on the phone) skips the wait, and *Analyse new ideas* on the Ideas page does every waiting video and then sorts. An idea saved as only a link gets its title and description from the video; words you wrote are never replaced. Limits: 90 minutes; nothing that needs signing in.
  Set up once (about 6.5 GB, Ollama open): `python3 explore/ideavideos.py setup`, then restart the dashboard. Try a link without touching your ideas: `python3 explore/ideavideos.py try "https://…"`. Settings in `assistant/assistant.json`: `vision_model`, and `"idea_videos": false` to only do the ones you ask for. If a download fails it updates yt-dlp itself, at most every three days.
- **Canvas** (a tab of each project, `#canvas/<id>`, code in `explore/canvas/`): the fashion tool's free-form board. Drop, paste or pick images (they also go in the journal), write text, draw rectangles and ellipses, and place the project's tasks (tick them there), resources and ideas as cards. Drag to pan, or hold Space over an item; scroll to zoom; Shift-drag selects several; drag the link button to connect two items, click a line for its colour, arrow and curve; Shift while resizing an image or shape stretches one side; Cmd+Z undoes adds, deletes, moves, sizes and connections. Everything saves as you go. **Plan** in the Add panel lays the project's tasks out in order as a cascade, a column per stage, joined by arrows; press it again after changing the plan and it adds the new tasks and redraws the order (`canvas/plan.js`). **Fashion archive** in the same panel shows the fashion tool's references, filtered by folder, title, tag or description; click or drag one to add it. An image or a PDF's first page is copied into the project, so it stays when the fashion tool is off, and a text reference becomes a text item (`canvas/archive.js`, read-only, no AI). Not carried over: A4 page spreads, widgets and concept analysis.
- **Getting unstuck**: mark a task *Blocked* or *Learning required* and say what's unclear. A panel walks Identify → Learn → Methods → Practice exercise → Confirm → Return to task; the practice exercise is linked to the task, and *back to the task* puts it to Ready.
- **Learning**: pathways (foundations → first attempt → application → refinement, optionally a practice programme) with concepts and exercises; skills shared across interests, with levels you change yourself and their history.
- **Sessions**: start one from a task, an exercise, a book or an interest (the bottom edge times it) or log one afterwards from History; every field but the activity is optional. No streaks. *Reserve time* there keeps a deliberate session (warns if it overlaps the timetable).
- **Library**: books (author, reading status, where you are, chapters, saved passages with location), articles, videos, tutorials, material references, research, linked to interests, skills, projects and ideas.
- **History**: what you explored, learned, made and practised, by month, with your sessions; portfolio view.
- **Modes** (bottom edge of Projects): Break (everything open), Term (ambitious projects rest, with their place kept) and Custom (you choose whether they rest). If the timetable looks like term time, Projects offers to switch; it never switches by itself.
- **Timetable**: read-only, through `/api/fashion/commitments` (the fashion tool must be running). Explore never writes to it, so lectures, gym and meals are untouched. Availability hours and the shortest useful gap open from Custom (`#settings`).

**Companion** (the same local Ollama model and settings as the assistant, `assistant/assistant.json`): from the header, an idea, a project, a blocked task, a pathway or a book. Roles: idea development, learning planner, project companion, unblocking, progress review. It reads Explore's data for context and can only *propose* changes (idea updates, projects, breakdowns, pathways, exercises, tasks, blocker notes, simpler alternatives, sessions, summaries, next actions, skill levels, library items); each is a card with Accept / Not now, re-validated on accept and written through the same validated service as the page. Its notes are marked as the model's explanation, apart from your notes and sources. It runs with a context of at least 16,384 tokens, whatever `num_ctx` says, because plans don't fit in less. To replay a planning chat on the real model without touching your data: `python3 explore/try_companion.py 3`. If Ollama is off, the companion says so and everything else works.

Data: SQLite in `explore/data/explore.db` with images in `explore/data/media/` (git-ignored, never served as files). The schema is versioned (`PRAGMA user_version`, `MIGRATIONS` in `explore/exploresvc.py`) and upgraded in place. API: `/api/explore/*` (see the top of `exploresvc.py` and `exploreai.py`).
Tests: `python3 -m unittest explore/test_explore.py explore/test_ideavideos.py explore/test_ideasort.py`, `node explore/test_suggest.mjs`, `node explore/test_idea_map.mjs` and `node explore/test_plan.mjs`.

## Leaving

`Leaving →` on the glass opens `leave/`: tap where you're going (Shops, Gym, Laundry, Bins, or
your own lists; keys 1–9 work too) and one checklist builds from all of them. Something two
lists share shows once, with a coloured dot for each trip that needs it. An either-or item
written like `Wallet / keycard` drops out when another list already brings one of them. The
Wear card uses `/api/weather`: trips of 15 minutes or less get clothes for how it feels right
now (`quick`), longer ones for the coldest part of the next hours. Lists, colours and minutes
out are edited on the page ("Edit lists"; the phone is on the "Every time" list) and kept in localStorage `dash.leave`; ticks clear
themselves 3 hours after the last one. Tests: `node leave/test_lists.mjs`.
