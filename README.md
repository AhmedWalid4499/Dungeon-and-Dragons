# Questkeeper

A website for running tabletop fantasy campaigns with your friends. The Dungeon Master gets a full command centre, players get guided character creation and interactive sheets, and everyone shares live dice, chat and combat.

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

## Running it

You need [Node.js](https://nodejs.org) **22.13 or newer**.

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

All data is stored in a single SQLite file at `data/questkeeper.db`. Back up that file to back up everything.

### Settings (environment variables)

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | Port the server listens on |
| `DATABASE_PATH` | `data/questkeeper.db` | Where the database file lives |

## Putting it online for your friends

The app is a single Node server, so any host that runs Node or Docker and gives you a **persistent disk** will work, for example Render, Railway or Fly.io.

With Docker:

```bash
docker build -t questkeeper .
```

```bash
docker run -p 3001:3001 -v questkeeper-data:/data questkeeper
```

On a hosting provider:
1. Point it at this repository.
2. Set the build command to `npm install && npm run build` and the start command to `npm start`.
3. Attach a persistent disk and set `DATABASE_PATH` to a file on that disk, for example `/data/questkeeper.db`.
4. Serve it over HTTPS (most hosts do this automatically).

Quick option for a game night on the same Wi-Fi: run `npm start` and have friends open `http://<your-computer's-local-IP>:3001`.

## Project layout

```
client/   React + TypeScript + Tailwind front end (Vite)
server/   Express API, Socket.IO real-time events, SQLite storage
shared/   Rules data, dice engine and types used by both sides
```

## Legal

This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License. Questkeeper is an independent fan project and is not affiliated with or endorsed by Wizards of the Coast.
