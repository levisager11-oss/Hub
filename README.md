# Hub

An airport builder seen from above, made for Toki. You lay out runways, taxiways and
stands tile by tile, put a terminal together from modules, connect it to the road and sign contracts with
airlines. Planes land, taxi, get fuel and bags; passengers walk through your terminal as tiny people, queue,
shop and board. Career (eight classes, three difficulties), four airports with medals, goals of the week, an
endless rating, sandbox, a daily challenge and airports shared on Toki. English and German, for phones and big screens.

## What 2.0 added

- **Airports** (`AIRPORTS` in `src/sim/defs.ts`, mode `"airport"`): an island (water everywhere, the
  **landfill** tool turns your water into ground), a mountain valley (rock walls `T_ROCK`, fog and snow most of
  the year), a city airport (houses all round, dear land, no take-offs or landings 23:00–06:00: `curfew()` in
  `flights.ts`, contracts only land by 19:00) and a freight hub (mostly freight offers, flying at any hour).
  Each has a fixed class, its own map (`genMap` in `world.ts`), one save slot and bronze, silver and gold
  medals (goal lists, checked at the end of each day like the career's goals). An airport opens when the career
  has reached its class (`careerTier()` in `store.ts`: the saved career, the record and the class badges) or
  with bronze at the airport before it.
- **World gateway**: an eighth career class after the mega hub. From the mega hub on, long-haul offers can be
  international (`Contract.intl`): they need **passport control** (`customs`, a terminal module), pay more per
  passenger, and their passengers queue there after security (departures) or before baggage claim (arrivals)
  (`toCustoms` / `qCustoms` in `pax.ts`). Contracts can be put in the **night** (23–04) for 12 % more.
- **Goals of the week**: three goals (easy, medium, hard) picked from the UTC week's Monday (`weekGoals`), the
  same for everyone; one day in the career or at an airport that reaches one pays a reward once. The game hands
  them to the world as `w.rt.week`; which are done is kept in the store.
- **Rating**: the average day points of the last 7 days (`weekRating`), endless; its best is a Toki list.
- **Shared airports** (Toki creations, `src/sim/share.ts`): the layout (ground, surfaces, land, buildings,
  airlines under contract) as JSON, a few thousand characters, with a picture rendered from above. Opened ones
  become a sandbox copy in a slot of their own (`store.shared`), so they never give scores or badges. Every
  value of a shared layout is checked before use.

Saves stay at version 1: the new fields (`ap`, `medal`, `from`, `title`, `best.rating`, `DayStats.intl`) are
optional, so older saves load as before.

## Run it

```
npm install
npm run dev        # http://localhost:5173
npm test           # the simulation, texts and toki.json
npm run typecheck
npm run build      # → dist/ (what Toki hosts)
npm run bot -- 40 5 normal -v   # a scripted player: days, seed, difficulty
                                # (runBot(..., "career", "valley") plays an airport instead)
```

Everything is bundled: no fonts, scripts or pictures come from other servers. Sound files live in
`public/audio/`; a missing file never breaks the game.

## How it is built

- `src/sim/` is the game itself, with no browser in it: the map, building, planes and the tower, passengers,
  contracts, money, tiers, events, saving. It runs in fixed steps of 1/30 s from a seeded random number
  generator, so the same seed and the same actions always give the same day. The tests and the bot use it directly.
- `src/render/` draws the world on a canvas (ground in cached chunks, building and plane sprites, light and
  shadow by time of day, weather).
- `src/ui/` is the interface in plain HTML: top bar, panels, cards, menu.
- `src/app.ts` joins them: input for mouse and touch, the loop, tutorial, saving.

## Scores on Toki

The game calls `toki.score(points[, board])`, `toki.achievement(id)` and `toki.event(name)`; outside Toki these do nothing.

- **Airport score** (main list): a career's best day. Each evening the day is rated from passengers handled,
  how many flights were on time and how happy passengers were, plus a bonus for the tier reached. Only a new
  best is sent.
- **hard**: the same score for careers on hard.
- **daily**: the daily challenge. Everyone gets the same map and offers (seed from the UTC date) and three
  days; the score is passengers × satisfaction × punctuality, plus 40 per cargo flight.
- **pax-day** and **flights-day**: the most passengers and the most flights in one career day.
- **rating**: the best 7-day rating, in the career or at an airport.
- **island**, **valley**, **city**, **freight**: each airport's score (medal bonus plus best day points).

Sandbox games and shared airports send no scores. `toki.json` lists the 30 achievements and the boards;
`scripts/toki-json.py` writes it (also the update notes) and `scripts/pics.cjs` makes the cover and screenshots
from the running game. The Toki script in `index.html` is v17, copied unchanged.

### Stats moments (`toki.event`)

| Name | When |
| --- | --- |
| `career-start` | a new career is started |
| `sandbox-start` | a new sandbox is started |
| `airport-start` | one of the four airports is started |
| `tutorial-done` | the career tutorial is finished or skipped |
| `first-landing` | the first plane lands in a game |
| `first-contract` | the first contract is signed in a game |
| `tier-2` … `tier-8` | the career reaches that class (8 is the world gateway) |
| `airport-medal` | a medal is won at an airport |
| `weekly-goal` | a goal of the week is reached |
| `rating-week` | a game has its first 7-day rating |
| `daily-done` | a daily challenge is finished |
| `bankrupt` | the bank closes a hard career |
| `creation-shared` | an airport is published on Toki |
| `creation-opened` | a shared airport is opened |
