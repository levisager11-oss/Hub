# Hub

An airport builder seen from above, made for Toki. You lay out runways, taxiways and
stands tile by tile, put a terminal together from modules, connect it to the road and sign contracts with
airlines. Planes land, taxi, get fuel and bags; passengers walk through your terminal as tiny people, queue,
shop and board. Career (seven tiers, three difficulties), sandbox and a daily challenge. English and German,
for phones and big screens.

## Run it

```
npm install
npm run dev        # http://localhost:5173
npm test           # the simulation, texts and toki.json
npm run typecheck
npm run build      # → dist/ (what Toki hosts)
npm run bot -- 40 5 normal -v   # a scripted player: days, seed, difficulty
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

Sandbox games send no scores. `toki.json` lists the 28 achievements and the boards; `scripts/toki-json.py`
writes it and `scripts/pics.cjs` makes the cover and screenshots from the running game.
