# Desperate Housewives D&D

A website for running tabletop fantasy campaigns with your friends. The Dungeon Master gets a full command centre, players get guided character creation and interactive sheets, and everyone shares live dice, chat, combat and battle maps.

## Features

### Dungeon Master view
Built around the DM Campaign Tracker spreadsheet, tab for tab:

| Spreadsheet tab | In the app |
| --- | --- |
| Dashboard | Six key numbers, "Where we are now", next-session countdown, campaign progress, party roster, active quests, quest and NPC charts, recent sessions |
| Session Log | Timeline with the newest session highlighted; DM prep notes stay private |
| Party | Each player's character (HP, AC, passive perception, spell DC) plus private DM notes: status, backstory hooks, goal, secret |
| Quests | Colour-coded status, filters and search; active quests feed the dashboard |
| NPCs | Attitude colours, dead NPCs greyed out, secrets hidden from players |
| Locations | Visited vs heard-of, with unexplored secrets kept private |
| Loot & Gold | Table with "gold held", "items value" and magic item totals |
| Plot Threads | DM-only loose ends and payoff ideas |
| Initiative | Live combat tracker (see below) |
| Quick Rules | Searchable DCs, conditions, cover, rests and combat actions |
| Monsters | All 341 SRD 5.2 monsters plus an encounter builder (see below) |
| Schedule | Date polls, RSVPs, calendar invites and reminder emails (see below) |
| AI helpers | Session recaps and an NPC generator powered by Claude (optional, see below) |

Every quest, NPC, location and session has an **eye toggle**. Hide something until the party discovers it, then reveal it with one click and it appears on every player's screen instantly.

### Player view
- **Character builder**: class → species → background → ability scores (standard array, point buy or 4d6 drop lowest) → skills → details. All the maths is done for you.
- **Interactive character sheet**: click any ability, save, skill or attack to roll it for the whole table. Includes HP with damage, healing and temp HP, hit dice, death saves, conditions, exhaustion, spell slots (calculated per class and level), inventory and coins, features, level up, and short and long rests.
- **Campaign overview**: "Previously…" recap, next session, active quests and your party.

### Monsters and encounter builder
- All 341 monsters from the SRD 5.2, with full stat blocks. Search and filter by name, type and challenge rating.
- Pick "Goblin ×4" and the builder shows whether the fight is **Easy, Medium, Hard or Deadly** for your party's levels (2024 XP budgets).
- **Send to combat** in one click: HP and initiative can be rolled, monsters can start hidden, and tokens drop onto the active battle map (Large and bigger monsters take more squares).
- In the combat tracker, open any monster's stat block and click its attacks and damage to roll them in secret.
- Save encounters to reuse later.

### Scheduling
- The DM proposes up to six dates, or confirms one directly. Players answer **Going / Maybe / Can't** and the most popular date is highlighted.
- Confirming emails everyone a calendar invite (`.ics`), with Google Calendar and download links on the page too.
- A reminder email goes out the day before, in each player's own time zone. Cancelling sends a cancellation to calendars.

### Handouts, whispers and rumours
- **Handouts**: letters, maps and portraits with text and an image. Keep them hidden, reveal them to the whole party, or give them to chosen players. The handout pops up on their screen.
- **Whispers**: private chat between the DM and one player (players can whisper only to the DM). Dice rolls are always public, even when typed in a whisper.
- **Rumours & gossip board**: players pin up what they heard (anonymously if they like). The DM secretly marks each one true, half true or false, and can stamp the verdict for everyone later.

### Help for new players
- **Help me choose**: four plain questions ("Do you like hitting things, sneaking or casting spells?") suggest the classes you'll enjoy most. Every class, step and ability is explained in plain words, and the wizard can pick good skills for you.
- **Level-up helper**: shows what you gain at the new level with a one-line explanation of each feature, tells you what to pick (subclass at 3, ability increase or feat, Epic Boon at 19, invocations, metamagic, expertise) and fills in the sheet: HP, ability scores and the new features.

### Character extras
- **Portraits**: upload a photo or drawing for a character. It shows on the sheet, the party page and the battle map token.
- **Equipment and magic items**: browse all SRD 5.2 weapons, armour, gear, tools and magic items from the inventory tab. Adding a weapon also adds its attack with the right bonus, and armour can set your AC.
- **PDF**: the **PDF** button on a sheet opens a clean printable version. Choose "Save as PDF" in the print dialog.
- **Animated dice** and optional roll sounds (with a flourish for natural 20s). Toggle them on the Account page or with the speaker button in the dice tray.

### Phone app and notifications
- Install the site as an app: **Add to Home Screen** on iPhone (Safari) or **Install app** on Android and desktop Chrome.
- Turn on notifications on the Account page to get **"It's your turn!"**, new handouts, whispers and session announcements even when the app is closed.

### AI helpers (optional)
- **Session recap**: turns the session log (never the DM-only notes) and your bullet points into a "previously on…" story to read aloud, save on the session or post to the table.
- **NPC generator**: invents an NPC that fits your setting, with appearance, voice, a secret and a hook. Save it to your NPCs in one click.
- Works with either an `OPENAI_API_KEY` or an `ANTHROPIC_API_KEY` (see settings below). If both are set, Claude does the writing. Without either, the page explains how to turn it on.

### Storybook (AI, optional)
- Turns each session into a **chapter of a novel**: the AI retells the session log in the style you pick (cosy mystery, epic fantasy, gothic, and more), weaving in players' shared diary entries and, if you recorded the session, a little of what was said at the table.
- Chapters start as drafts. The DM can read, edit, ask the AI to rewrite with wishes ("more Gabrielle", "end on the letter"), reorder and **publish**. Players only see published chapters.
- Download the whole book as **EPUB** (Kindle, Apple Books, Google Play Books; send it to Kindle with Amazon's "Send to Kindle") or **Word**, with a cover picked from the art gallery.
- Chapters can also be written by hand without any AI key.
- **Order a printed copy**: download a print-ready **paperback** (inside pages PDF at 5×8″, 5.5×8.5″ or 6×9″, with a title page, contents, chapter openings, page numbers and running heads) and a **wraparound cover** PDF (back with blurb and the names of everyone at the table, spine, front picture from the art gallery). Sized to Amazon KDP's rules (bleed, margins, spine width for cream or white paper), so the group can upload them to KDP or Lulu and order copies. The AI can write the back-cover blurb.
- **Between-session scenes** linked to a session are woven into that session's chapter, and any scene can become a short interlude chapter of its own.

### Prep my next session (AI, optional)
- One button on the DM dashboard. The AI reads the last sessions (cliffhanger and "DM notes for next time"), open quests, plot threads and the NPCs met, then plans the next session: a **three-scene outline**, an **encounter balanced for your party's levels** using real SRD monsters (the app checks and adjusts the numbers itself), **two new NPCs** with looks, personality, secrets and an AI voice, a **handout** with a picture idea, treasure and tips.
- Everything is a draft. Keep what you like with one tap each: add an NPC (hidden from players), save the encounter or open it in the builder, make the handout (optionally with the AI painting it), or copy the plan into your DM notes.

### Ask: the DM's table helper (AI, optional)
- In the table panel, the DM taps **Ask** mid-session: rules questions ("How does grappling work?"), names, ideas ("what's in the chest?") or "What would Mrs. McCluskey say?". Answers are short and use your campaign notes. Only the DM sees them.
- In-character answers can be read out by the NPC's AI voice with **Speak it**, or posted to the table chat.

### Between sessions
- Play out **letters, shopping trips and secret meetings** in writing between game nights. Anyone can start a scene, with the whole party or just some players (private scenes are only visible to those players and the DM).
- The DM can speak as any NPC, and with an OpenAI key have the NPC's line read by an AI voice. Players write as their characters. Everyone involved gets a notification.

### Wrapped
- An end-of-season recap shown as a **swipeable story** (tap or swipe for the next card): game nights, dice rolled, the most natural 20s, the unluckiest roller, the DM's crits against you, favourite NPC, treasure found, words written and pictures painted, all counted from the campaign itself.
- With AI switched on it adds a season title, playful awards and the funniest real lines from recordings and chat. The DM makes it (for the whole campaign or from a given session on) and players get a notification to watch it.

### Art gallery (AI, optional)
- Describe a character, NPC, place, item or handout and the AI paints it in your campaign's **art style** (set once, used for every picture, so they all match).
- Use a picture as your character's portrait, the Storybook cover, or (DM) turn it into a handout. Download, remix or rename it.
- Pictures made as **handouts** stay hidden from players until the DM turns them into a handout and shares it.
- Players can make up to 12 pictures an hour and the DM 40, with 150 per campaign per day, to keep your OpenAI bill in check. Needs an `OPENAI_API_KEY`.

### Background sound
- The DM taps **Sound** in the table panel and picks a mood: sunny cul-de-sac, cosy kitchen, busy tavern, forest, campfire, creepy cellar, rain, thunderstorm, wind, gentle harp, music box mystery, something's wrong, or battle drums.
- It plays quietly on **everyone's device** at once. Each person can turn it down or mute it just for themselves from the little pill at the bottom of the screen.
- The sound is made inside the browser, so it needs no key, costs nothing and works offline. Phones need one tap ("Tap to hear the sound") before a page is allowed to play sound.

### Session recorder (AI, optional)
- DM menu → **Record session**. Put a phone or laptop in the middle of the table and press record. Every few minutes the audio is turned into text, and when you stop, **Write session notes** has the AI fill in the session log (title, what happened, key events, NPCs, loot, cliffhanger, XP). Check and edit them, then add them as a new session or fill in the gaps of an existing one.
- Everyone sees a red **Recording** badge and a note in the chat while it runs. Only the text transcript is kept: the audio is thrown away as soon as it has been turned into text.
- Keep the recording tab open with the screen on (the app asks the phone to stay awake). You can move around the site while it records.
- Costs roughly 30 to 40 US cents per hour of play. Needs an `OPENAI_API_KEY`.

### Notebook and diary
- Every player (and the DM) gets a **private notebook** that nobody else can read, not even the DM.
- They also get an **in-character diary**. Diary entries can be **shared with the table**, and shared entries help the AI write that session's Storybook chapter from the characters' point of view.

### Homebrew workshop
- Anyone (DM or player) can make their own **spells, items, monsters, species, classes, backgrounds and feats** on the Homebrew page (top menu, or Reference → Homebrew inside a campaign).
- Homebrew appears alongside the built-in lists everywhere: the spell list, the item picker, Monsters & encounters, combat, the battle map, and the class, species and background choices when making or editing a character. Homebrew feats can be added from a character's Features tab.
- **Shared** homebrew is visible to everyone who plays in a campaign with you. Turn sharing off to keep something to yourself (new monsters start private, so players can't peek).
- Only the author can edit or delete an entry; anyone who can see it can make their own copy to tweak.

### AI character voices (optional)
- In the table panel, press **Speak**, pick who is talking (an NPC or anyone), choose a male, female or neutral voice, describe how they sound ("gruff old dwarf"), and type the line. **Hear it first** plays it only for you; **Speak to table** puts it in the chat and plays it for everyone.
- NPCs can have a saved AI voice (DM-only field on the NPC), and the app remembers the voice you last used for each speaker.
- Lines are marked "AI voice" in the chat. Each device can turn auto-play off.
- Needs an `OPENAI_API_KEY` (see settings below). It's an OpenAI **API** key from platform.openai.com, which is separate from a ChatGPT subscription and billed per use.
- OpenAI is retiring its old text-to-speech endpoint on 6 January 2027, so the app uses OpenAI's Realtime API and only falls back to the old endpoint while it still exists.

### Backups
- **Settings → Download campaign backup** saves notes, encounters, rumours, maps, handouts, the Storybook, the art gallery, between-session scenes and all their images to one file. Players' private notebooks are not included.
- **New campaign → Restore from backup** brings it back as a new campaign. Players join again with the new code.

### Spell list
- All 339 spells from the SRD 5.2, searchable by name or text and filterable by class, level, school, concentration and ritual.
- Players tap **Browse spell list** on their sheet to add spells. Each spell then shows its full text, and damage spells get a one-tap damage roll. Cantrips scale with character level.
- Homebrew spells can still be added by name.

### Battle maps
- **Original generated maps**: dungeon, cavern, forest clearing and tavern. Roll as many as you like.
- **Your own maps**: upload an image (stored in the database) or paste an image link, then set how many squares wide it is.
- **Free sources**: the app links to free map sites (2-Minute Tabletop, Dyson Logos, r/battlemaps, Forgotten Adventures, Tom Cartos, Watabou, Dungeon Scrawl). Download a map and upload it.
- **Tokens**: add the party in one click, add monsters in batches, or place everyone from the combat tracker. Tokens show HP bars and highlight whose turn it is.
- Players drag **their own** token. The DM can move, hide, resize or recolour any token.
- **Fog of war**: the DM paints areas to reveal or hide. Tokens in fog are hidden from players.
- **Ruler and pings** that everyone sees live. Pan, zoom and pinch work on phones and tablets.
- The DM chooses which map the players see, and they get a notification when one appears.

### Accounts
- Sign up with a username, display name and (optional) email. Sign in with username or email.
- **Account page**: change display name, email and password, or sign out every other device.
- **Forgot password**: if email is set up (see below), players get a one-hour reset link by email.
- **Site admin**: the first account created is the admin. The admin can see every account and create a reset link for anyone, which works even without email.

### Campaigns and join codes
- The DM creates a campaign and gets a 6-character code such as `JQ5-SK8`.
- Players click **Join with code**, or open the invite link `https://your-site/join/JQ5SK8`.
- The DM can regenerate the code or remove players at any time.

### Live table (real time for everyone)
- **Dice**: rolled on the server so nobody can fudge them. Supports advantage/disadvantage, `4d6kh3`-style notation. Every roll is shown to the whole table.
- **Chat**: type `/r 1d20+5 Stealth` to roll from the chat box.
- **Combat tracker**:
  - The DM adds the party and monsters (HP as a number or as dice like `2d8+2`), rolls initiative for NPCs and runs turns and rounds.
  - Defeated enemies are skipped automatically.
  - Players roll their own initiative and get an "It's your turn!" alert.
  - Players only see enemies as Healthy, Bloodied or Down, never exact HP.
- **Presence**: see who is online right now.

## Running it on Railway

The repository includes a `Dockerfile` and `railway.json`, so Railway builds it automatically.

1. In your Railway project, open the web service (this repository) and go to **Variables**.
2. Add a variable reference so the app can reach your Postgres database:
   `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   (use your database service's name in place of `Postgres` if you renamed it).
3. Go to **Settings → Networking** and click **Generate Domain** to get a public web address.
4. Deploy. The app creates its tables on first start. Health check: `/api/health`.
5. Open the site and **create your account first**: the first account becomes the site admin.

Railway sets `PORT` itself. Don't add a `VOLUME` line to the Dockerfile: Railway rejects Dockerfiles that use it.

### Password reset emails (optional)

Without email, the admin creates reset links from **Account → Players & admin**. To send reset emails automatically, add these variables:

| Variable | Example | Notes |
| --- | --- | --- |
| `RESEND_API_KEY` | `re_…` | Easiest option: a free [Resend](https://resend.com) account. Works on every Railway plan. |
| `MAIL_FROM` | `Desperate Housewives D&D <noreply@yourdomain.com>` | Must be an address your email provider lets you send from. |
| `APP_URL` | `https://your-app.up.railway.app` | Used in the links. Optional on Railway. |

Or use your own mail server with `SMTP_URL` (for example `smtps://user:password@smtp.example.com:465`), or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` and `SMTP_PASS`. Railway's Hobby plan blocks outgoing SMTP, so Resend is the safer choice there.

### Other settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | Port the server listens on |
| `DATABASE_URL` | (none) | PostgreSQL connection string. Without it, an embedded database is stored in `./data` |
| `REQUIRE_DATABASE` | (off) | Set to `true` to make the app refuse to start without `DATABASE_URL`. Even without it, on Railway (or Render/Heroku) with no database the app logs a loud warning and shows a red banner on every page, because accounts would be wiped on each redeploy |
| `DATABASE_SSL` | automatic | `true` or `false` to force SSL on or off for the database |
| `ADMIN_USERNAMES` | (none) | Comma-separated usernames to make site admins |
| `OPENAI_API_KEY` | (none) | Turns on AI voices, the art gallery and the session recorder, and the AI writing (helpers and Storybook) when there is no Anthropic key. Create a key at [platform.openai.com](https://platform.openai.com). Usage is billed by OpenAI. |
| `ANTHROPIC_API_KEY` | (none) | Optional. When set, Claude does the AI writing (helpers and Storybook) instead of OpenAI. Create a key at [console.anthropic.com](https://console.anthropic.com). Usage is billed by Anthropic. |
| `AI_MODEL` | `claude-opus-5-5` | Claude model used for writing when `ANTHROPIC_API_KEY` is set |
| `OPENAI_TEXT_MODEL` | (automatic) | OpenAI model(s) for writing, comma-separated, tried first. Otherwise the app tries `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6-astra`, `gpt-5.2`, `gpt-5`, `gpt-4.1` in order and remembers the first one your account can use |
| `OPENAI_IMAGE_MODEL` | (automatic) | OpenAI model(s) for pictures. Otherwise tries `gpt-image-2.5-flare`, `gpt-image-2`, `gpt-image-1.5`, `gpt-image-1` |
| `OPENAI_TRANSCRIBE_MODEL` | (automatic) | OpenAI model(s) for the session recorder. Otherwise tries `gpt-4o-transcribe`, `gpt-4o-mini-transcribe`, `whisper-1` |
| `OPENAI_VOICE_ENGINE` | `auto` | `auto` (Realtime API, falling back to the old speech endpoint), `realtime`, or `speech` |
| `OPENAI_VOICE_MODEL` | `gpt-realtime-2.1-mini` | Realtime model used for voices |
| `OPENAI_TTS_MODEL` | `gpt-4o-mini-tts` | Model for the old speech endpoint (retired by OpenAI on 6 Jan 2027) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | generated | Keys for push notifications. Generated and saved in the database automatically if not set |
| `VAPID_SUBJECT` | your `APP_URL` | Contact URL or `mailto:` address sent to push services |

### Error alerts

Crashes on the server or in a player's browser are recorded on **Account → Site errors** (admins only). Admins who have an email address also get an alert email, at most once per error every 6 hours, when email is set up.

## Running it on your computer

You need [Node.js](https://nodejs.org) **22.13 or newer**. No database setup is needed: without `DATABASE_URL`, the app uses an embedded PostgreSQL stored in `data/`.

```bash
npm install
```

**To play or try it out**, build the app and start the server:

```bash
npm run build
```

```bash
npm start
```

Then open http://localhost:3001.

**To change the code with live reload:**

```bash
npm run dev
```

Then open http://localhost:5173.

With Docker:

```bash
docker build -t dhd .
```

```bash
docker run -p 3001:3001 -e DATABASE_URL=postgres://user:pass@host:5432/db dhd
```

**To run the automated tests** (they start a real server on an embedded database, or on `DATABASE_URL` if set):

```bash
npm test
```

GitHub runs the type check, the build and these tests on every push (`.github/workflows/ci.yml`).

Quick option for a game night on the same Wi-Fi: run `npm start` and have friends open `http://<your-computer's-local-IP>:3001`.

## Project layout

```
client/   React + TypeScript + Tailwind front end (Vite)
server/   Express API, Socket.IO real-time events, PostgreSQL storage, email
shared/   Rules data, dice engine and types used by both sides
test/     API tests (node:test)
client/src/data/srd-*.json   SRD 5.2 spells, monsters and items (the server reads the monsters for session prep, so the Dockerfile copies this folder)
```

## Legal

This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License. The spell, monster and item data was converted from the [5e-bits/5e-database](https://github.com/5e-bits/5e-database) project (MIT licence). Generated battle maps are drawn by the app's own code. Desperate Housewives D&D is an independent fan project and is not affiliated with or endorsed by Wizards of the Coast.
