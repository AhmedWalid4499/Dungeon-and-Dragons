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

Every quest, NPC, location and session has an **eye toggle**. Hide something until the party discovers it, then reveal it with one click and it appears on every player's screen instantly.

### Player view
- **Character builder**: class → species → background → ability scores (standard array, point buy or 4d6 drop lowest) → skills → details. All the maths is done for you.
- **Interactive character sheet**: click any ability, save, skill or attack to roll it for the whole table. Includes HP with damage, healing and temp HP, hit dice, death saves, conditions, exhaustion, spell slots (calculated per class and level), inventory and coins, features, level up, and short and long rests.
- **Campaign overview**: "Previously…" recap, next session, active quests and your party.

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
- **Dice**: rolled on the server so nobody can fudge them. Supports advantage/disadvantage, `4d6kh3`-style notation, and private rolls to the DM.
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
| `DATABASE_SSL` | automatic | `true` or `false` to force SSL on or off for the database |
| `ADMIN_USERNAMES` | (none) | Comma-separated usernames to make site admins |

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

Quick option for a game night on the same Wi-Fi: run `npm start` and have friends open `http://<your-computer's-local-IP>:3001`.

## Project layout

```
client/   React + TypeScript + Tailwind front end (Vite)
server/   Express API, Socket.IO real-time events, PostgreSQL storage, email
shared/   Rules data, dice engine and types used by both sides
client/src/data/srd-spells.json   SRD 5.2 spell list
```

## Legal

This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License. The spell data was converted from the [5e-bits/5e-database](https://github.com/5e-bits/5e-database) project (MIT licence). Generated battle maps are drawn by the app's own code. Desperate Housewives D&D is an independent fan project and is not affiliated with or endorsed by Wizards of the Coast.
