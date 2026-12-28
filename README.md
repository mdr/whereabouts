# Whereabouts

A geography game where you answer by **painting how sure you are** on a
world map instead of dropping a pin: a tight spot when you know, a wider
spread to hedge. The scoring is a proper scoring rule, so painting your
honest belief scores best, and a confident guess a little off still earns
partial credit.

Play at https://whereabouts-game.fly.dev: host a game and share its
four-letter code (up to 24 players and 24 spectators), or practise solo. On
a Quest headset, practice and games can be played in VR, spraying paint
onto a globe. Rounds mix landmark photos, place names, countries,
flags, islands, lakes and seas, and US states.

## Run

```sh
nix develop        # or let direnv load the shell
pnpm install
pnpm dev           # client on http://localhost:5173, game server on :8787
                   # (CLIENT_PORT and PORT move them, for a second pair)
```

Open two browser tabs at http://localhost:5173 to play against yourself:
host a game in one, join with the code in the other. Tabs are separate
players because the reconnect token lives in session storage.

Other commands:

- `pnpm check`: `vp check` (Oxfmt formatting, type-aware Oxlint and the typecheck, via Vite+), Knip (unused files, exports and dependencies) and all tests.
  CI runs exactly this plus the client build, in a slimmer Nix shell
  (`nix develop .#ci`: node, pnpm and jq) whose paths all come from
  cache.nixos.org; the pnpm store is cached between runs with actions/cache.
- `pnpm test`: unit tests for scoring, paint, the game state machine, the
  protocol codec, server config and client components, plus `*.iwbt.ts`
  (isolated whole-backend tests) in `packages/server/src/iwbt`: players
  (`TestPlayer`) host, join, paint and lock in against the real server running
  inside the test's process, on a fake clock, through the browser client's
  WebSocket.
- `pnpm lint:fix` and `pnpm format` to tidy up.
- Browser end-to-end tests in `packages/client/browser/tests`, run by
  Playwright Test in your installed Chrome. They are written against the
  page objects in `packages/client/browser/pages`: one per screen, and each
  action that moves to another screen returns that screen. Page objects find
  elements by the test ids each component declares in its `*TestIds.ts`
  module. Most specs are `*.iwft.ts` (isolated whole-frontend tests): the
  client against the real game server running inside the test's process
  (the `game` fixture in `browser/game-server`), on a fake clock the test
  moves, with games set up and checked through it. They need no network:
  every request beyond localhost is answered from `browser/offline/offline-world`
  (the map at zoom 0–1 and relief at 0–2, which MapLibre overzooms, Latin
  labels, flat terrain, a stand-in photo and the headset controllers; about
  4 MB, built by `scripts/build-offline-world.ts`), and any other request
  fails the test. One spec,
  `multiplayer.e2e.ts`, plays on the dev servers instead, as the check that
  client and server work together. `task iwft` runs the isolated specs,
  starting only a Vite dev server of its own (`task iwft -- solo host` for
  some); `task e2e` starts Vite and the game server and runs the e2e specs. Every
  run picks free ports, so runs in other worktrees never collide; `task browser` runs both. `pnpm smoke` runs `solo`.
  Screenshots go to `smoke-out/iwft/` and `smoke-out/e2e/`. `task coverage`
  runs the unit tests and the isolated specs recording V8 coverage (browser
  and in-process server) and merges them with monocart-coverage-reports into
  `smoke-out/coverage/report/`. `task voiceover` drives the real VoiceOver through a
  screen and prints what it says ([docs/screen-reader-testing.md](docs/screen-reader-testing.md)).
  `task --list` shows what else there is.
  - `solo`: practice mode: paint, undo and redo, submit.
  - `multiplayer` (e2e): two players through setup, guessing, Done and Keep
    editing, the reveal and ready-up.
  - `flows`: refresh mid-round, late joiners and passing, play again.
  - `reconnect`: paint drawn while the connection is down reaches the
    server once it is back.
  - `load-failures`: a map or outlines that will not load say so, and
    Try again loads them.
  - `deadline`: paint cleared before the clock runs out scores as a pass;
    a stroke still going at zero counts, and everyone sees the same reveal.
  - `host`: removing a player, rejoining as a new one, ending the game
    early, the brush footprint.
  - `touch`: one finger paints; a two-finger pinch leaves no paint.
  - `phone`: every screen at iPhone size; fails if anything forces the
    page wider than the screen, or a control is off screen or covered.
  - `sound`: every sound the page starts through a two-player game and
    practice. It cannot say how anything sounds.
  - `vr [outDir] [baseUrl]`: practice in VR on an emulated Quest 3 (Meta's
    IWER): enter VR, spray the globe, spin and zoom it, submit and see the
    answer, go on to the next round; then a flag round's flag, held in hand.
  - `prod [baseUrl]`: a production build actually loads the map, against
    `nix run` locally or the live site. It catches bundling problems dev
    mode hides, such as the MapLibre worker URL.

### On a VR headset

WebXR needs HTTPS, so a headset reaches the dev server through a Cloudflare
quick tunnel (no account needed; Vite allows its hostnames):

```sh
nix shell nixpkgs#cloudflared -c cloudflared tunnel --url http://localhost:5173
```

Open the `https://….trycloudflare.com` address it prints in the headset's
browser. The address changes every run, and anyone who has it can reach the
dev server, so stop the tunnel when done. If the address won't resolve at
first, give it a minute: a lookup made before the tunnel was ready can be
cached as missing. In practice, the VR button by Submit opens the headset
view. `/xr-check.html` (dev server only) reports what the browser's WebXR
supports, including whether page elements can show inside a session.
Outside passthrough the headset shows the moon, to the globe's scale, mapped with NASA's Lunar Reconnaissance Orbiter colour map (credit: NASA's Scientific Visualization Studio, [SVS 4720](https://svs.gsfc.nasa.gov/4720), public domain).

Server environment overrides for playtesting: `ROUNDS`, `ROUND_MS`,
`KERNEL` (`SINGLE`, `MULTI_EQUAL` or `MULTI_WEIGHTED`; the server refuses to start on anything else),
`PORT`, `STATIC_DIR`, and `CONNECTIONS_PER_ADDRESS` for browser tests, which all
reach the server from one address.

## Deploy

The game runs on Fly.io as one always-on machine (`fly.toml`, app
`whereabouts-game`, London). Game state lives in the process, so it never
scales out. The flake builds everything:

- `nix build .#whereabouts`: the client bundle plus the server and its
  production dependencies, in the workspace layout it runs from in dev.
- `nix run`: serves that build locally on `PORT` (default 8787).
- `nix build .#image` (Linux only): the container, as a script that streams
  a docker archive to stdout.

Every push to `main` runs the checks and, alongside them, the `image` job,
which builds the image with Nix and pushes it to
`registry.fly.io/whereabouts-game:<sha>` with skopeo (caching skopeo's
blob info between runs, so layers already in the registry are skipped
rather than uploaded again). Once both pass, the
`deploy` job runs `fly deploy --image`, so a failed check never goes live
(it just leaves an unused image in the registry). It authenticates with the `FLY_API_TOKEN`
repository secret, a deploy token scoped to the app.

First-time setup, once, from the dev shell:

```sh
fly auth login              # interactive, in your browser
scripts/fly-bootstrap.sh    # creates the app and prints a deploy token
```

Store the token in 1Password, then add it to the GitHub repo as the
`FLY_API_TOKEN` Actions secret without it touching the clipboard:

```sh
op --account my.1password.com read "op://Private/Fly whereabouts deploy token/credential" \
  | gh secret set FLY_API_TOKEN -R mdr/whereabouts
```

For local `fly` commands, `scripts/fly.sh` pulls the token from 1Password
for that one command (`deploy/op.env` holds the reference):

```sh
scripts/fly.sh status
scripts/fly.sh logs
scripts/fly.sh deploy --image registry.fly.io/whereabouts-game:<sha>   # roll back or forward
```

Images are x86_64 Linux, so they are built in CI rather than on a Mac.

### Logs and metrics

The server writes one JSON object per line to stdout, which Fly collects:
Rivalis's and the transport's output too (with a `component` field), and a
room's with `room` set to its code. Read them live with `task fly:logs`
(`-- --no-tail` to print and stop), or search them in Fly's Grafana log search
(7 days kept). Every line has `build`, the commit the server was built
from (`WHEREABOUTS_BUILD`, set by the Nix build; `dev` otherwise), as do
client error reports and `/api/health`, which CI checks after a deploy.
`LOG_LEVEL` sets the
lowest level written (default `info`).

Requests are not logged one by one: only API calls other than the health
check, responses of 500 and above, and a missing `/assets/` file (an old tab
after a deploy). Each line has `level` (`info`, `warn`, `error`), `time` (ISO 8601), `msg` (a short sentence) and `build`; an event also has `code`, a stable name to search by:

- `server.started`, `server.stopping`, `server.error` (`kind`: `tickThrew`, `requestFailed`, `handleMessageRejected`)
- `request.completed`
- `connection.refused` (`reason`, `address`), `connection.rateLimited`, `connection.badMessage`
- `room.opened`, `room.closed` (`openMs`)
- `player.joined` (`playerId`, `name`, `role`, `rejoined`), `player.left`, `player.turnedAway` (`reason`, `address`), `player.removed`
- `game.started`, `game.ended` (`completed`); `round.started`, `round.revealed` (`painted`, `passed`, `missing`)
- `clientError.reported`, `clientError.rateLimited`

A group is searchable by prefix, e.g. `code:player.*`. What players guess or paint is never logged.

Prometheus metrics are served on `METRICS_PORT` (9091 on Fly; unset, as in
dev, serves none) at `/metrics`, apart from the public port. `[metrics]` in
`fly.toml` has Fly scrape it every 15 s into its managed Grafana (Explore, with
the Prometheus data source), where the `whereabouts_*` series are queryable: `rooms_open`,
`players_connected` and `spectators_connected` (gauges); `games_started_total`,
`games_ended_total{outcome}` (`finished`, `ended_early`),
`rounds_total{question_type}`, `player_joins_total{kind}` (`new`, `rejoined`),
`connections_refused_total{reason}`, `server_errors_total{kind}`,
`client_errors_total{kind}` (every valid report, whether or not the log keeps
it) and `client_errors_dropped_total{limit}` (`per_address`, `global`);
histograms `game_duration_seconds`, `room_lifetime_seconds` and
`players_per_game`; plus Node's `process_*` and `nodejs_*`, for
memory on the 512 MB machine. Label values are snake_case, unlike the logs'. To log or count something new, use the `App`'s
`logger` (`logEvent`) and `metrics.registry`.

`deploy/grafana/whereabouts.json` is a dashboard of them: players, games, rounds, errors and memory. Fly's Grafana has no API for dashboards, so import it by hand: in the app's Metrics (fly-metrics.net), Dashboards, New, Import, upload the file, pick "Prometheus on Fly", Import. After changing it, import again and choose to overwrite.

Players’ browsers report failures (a map, outlines or VR that will not load, uncaught errors) to `POST /api/client-errors`, which logs them at `warn` with `code: "clientError.reported"`. A report holds only the kind, an error message and stack with URL query strings removed, the screen and room code, the client build (logged as `clientBuild`, beside the server's `build`) and the user agent; never paint, guesses or tokens. It is limited to 5 per address, then 1 every 10 s, and 300 a minute overall.

## Layout

pnpm workspace with three packages (module by module, and checklists for common
changes: [docs/code-map.md](docs/code-map.md)):

- `packages/shared`: geo, scoring, H3 paint model, question pool, the wire
  protocol (zod schemas + view types), and the pure `Game` state machine. No
  I/O anywhere; the same code runs in the browser and on the server.
- `packages/client`: Vite + Preact. Screens: home, solo practice (places, countries, flags, islands, lakes and seas, or US states), and the
  online game (lobby, timed guessing, reveal, results). The map fills the
  screen with HUD cards over it; `PaintController` wraps the MapLibre map and
  brush input. Add `?dev` to the URL for the developer drawer.
- `packages/server`: Fastify for HTTP (health, static client in production)
  and Rivalis for rooms over WebSockets. `GameRoom` adapts one Rivalis room to
  one `Game`; `GameAuth` turns join tickets into room routing. The Rivalis
  WebSocket transport is vendored under `src/vendor` to avoid the native
  WebRTC dependency of `@rivalis/node`.

## Online play

- The front page has a hero picture (AI-generated, served as WebP from
  `packages/client/src/assets`, 800 px for phones), your name, three
  separate panels for hosting, joining with a code and practising solo,
  and a three-step how to play.
- The host creates a game and gets a four-letter code; others join with it,
  up to 24 players (one per player colour: the original eight, eight
  picked to stay distinct from them on the reveal's terrain, and eight more
  picked by eye) and up to 24 spectators. Spectators join with "Just watch", or are seated as one when
  every player seat is taken; they see each question and every reveal but
  have no paint, colour or score and are never waited on. A spectator can
  take a free seat at any point before the final results, sitting out the
  round under way and playing from the next, like a late joiner; a player
  can step back to watch only in the lobby, since mid-game they have
  scores. The host may be a spectator. Anyone
  already in the game can always reconnect; once both are full a newcomer is
  told the game is full, and a player the host removes frees their seat and colour.
  In the lobby the host picks the question mix: how many rounds of each kind
  of question, with a − / + per kind, and the rounds are their total (1 to
  15). The kinds are landmarks (photos), place names (cities and capitals),
  countries (by name) and flags (by flag): the same 194 countries with the
  same answer either way, painted whole or, for a small country, asked as a
  point (see docs/country-scoring.md), islands, lakes and seas,
  and US states (painted whole like countries). A flag round's reveal
  shows the flag of the country under the pointer (tapped, on a phone), and
  under each player the country most of their paint was in ("Peru 62%",
  green when it is the answer). The default is 2 of each of the first four,
  8 rounds. A strip of coloured cells, one per round,
  shows the mix to host and guests; the rounds come in a random order, and no
  country is asked twice. A setup saved before the mix is converted to one.
  The host also picks the round length (10, 20, 30, 45, 60, 90 or 120 seconds, as
  pills) and the map detail while guessing, from
  four picture choices (each a preview of the same frame, made by
  `scripts/map-detail-previews.ts`): Minimal (coastlines only, the
  default), Water (adds rivers and lakes), Physical (adds relief, natural
  colour, forests and ice) and Political (adds country borders). Place names
  never show while guessing. Practice remembers its own choice, set under
  the Practise button. The host also sets hints per player (0 to 3, default
  1): a hint shades a band of latitude or longitude the answer lies in,
  about ten of the answer's distance scales wide (1,500 km for a point), with
  the answer away from its edges. A band
  narrows one direction only (painting a whole band right round the world
  scores about 525, against 250 for a pass), so knowing where along it to
  look still counts. One per round at most, so two bands never box the
  answer in; the band is the same for everyone that round, private while
  guessing, and the reveal marks who used one. Practice hints are unlimited.
  The browser remembers the setup its host last chose,
  and a game it creates starts from that (settings the game no longer
  offers fall back to the default); joining someone else's game uses and
  saves nothing. Guests see just the decided values as tiles, which
  flash briefly when the host changes one. The lobby also offers Copy link and, where
  the browser supports it, Share, and a Leave button over the banner that
  goes home and gives the seat up at once. A guest just leaves; the host is
  asked first, told who takes over or that the game will close, since
  leaving alone closes it straight away.
- Rounds default to 60 seconds. Whatever is painted at the deadline is the guess;
  "Done" freezes it early, and the round ends as soon as every active
  player is done. With nothing painted the button reads "Pass": it scores a
  fixed 250, the same as a blank at the deadline, and stops the round
  waiting on you. That is half what a uniform wash over the whole world
  earns (about 500), so even the vaguest honest guess beats passing, but
  well above a confident guess in the wrong place (near 0). Once done, the button
  becomes "Keep editing", which takes Done back while the round is still
  running.
- Sounds, behind one per-device switch that starts on (a speaker button in
  the top bar, and "Sounds" in the lobby's This device section). While a
  stroke is held: a spray for Paint and a rubber eraser for Erase, each
  random slices of a real recording crossfaded so a long stroke never
  repeats the same stretch twice running (panning is silent). A whoosh for
  Clear when there was paint to wipe, a splat for filling a country, and a
  chicken for Pass. In online rounds, a ticking countdown over the last
  ten seconds, soft at first,
  timed to the deadline so its alarm lands on zero; two soft marimba notes
  rising as each round starts and falling when everyone finishes early
  (which stops the countdown before its alarm); applause for everyone at
  the final results. The recordings are CC0 from Freesound, cut and
  volume-matched into `packages/client/src/assets/sounds` (the sources are
  listed at the top of `packages/client/src/sound/sound.ts`); the marimba is
  synthesised. Audio starts on the first tap or key press, as browsers
  require, and on iPhone and iPad the silent switch mutes it.
- Paint is private until the round ends. The reveal shows the answer, every
  player's score, and lets you click a player to see their paint in their
  colour, or hide everyone's paint to see just the map and the answer. Rows
  are in this round's score order, winner first, with passes tagged and
  sat-out rows at the bottom; your own row is tinted. The round score is the headline on
  each row; the running total sits beside it, small, until the final
  standings, and the arrows show rank changes. There is no timer on the
  reveal: it advances when everyone has pressed Ready, or when the host
  presses Next.
- Late joiners spectate the current round and play from the next. A dropped
  player keeps their seat, score and current paint, and reclaims them on
  reconnect (a browser refresh is the common case). A connection that dies
  without closing, as after a phone changes network, is noticed by a ping
  with no answer within 3 seconds; the page pings every 15 seconds, and at
  once when it is shown again or the network returns. In the lobby the seat is
  held for 30 seconds (`SEAT_GRACE`), then freed; mid-game it is held for
  good. The host keeps the role while away; the longest-standing connected
  player acts as host meanwhile. An empty lobby stays open for the same 30
  seconds, so a host alone in it can refresh without losing it; an empty
  game stays open for 5 minutes mid-game (the round clock keeps running),
  and for 2 minutes on the final results.
- The host (or acting host) can hand the role over with the crown button on
  another online player's row, in the lobby or the players panel during a
  round. It is for good: the old host carries on as a player.
- The host can remove a player from any player list (the lobby, the players
  panel during a round, the reveal scores). Their seat, score and paint go
  and that tab cannot reclaim them; they may rejoin with the code as a new
  player. The host can also end the game early: the running round is scored
  as it stands and everyone goes to the final standings. Both are host-only
  and ask for confirmation in a dialog first.
- State is in memory on a single server process; a restart ends games in
  progress, and players are told the server restarted.

## How it works

- **Questions** live in `packages/shared/catalogue.json`, typed by what they
  ask about (`QuestionType` in `src/questions.ts`): landmarks, places,
  countries, flags, features (islands, lakes, seas) and US states. Each is
  about a place in `places.json`, which holds what is true of it however it
  is asked: its name, its article, its point, its area and its flag, so "Where is
  Albania?", "Paint the whole of Albania" and Albania's flag share one. Each
  question has a clue (a Wikimedia Commons photo, a name, or the place's
  flag) and an answer: the place's point, or its area
  painted whole, whose outline is in `outlines.json`. Landmarks are asked by photo ("Where is this?"), places by
  name ("Where is Yaren?"). The place set is capital cities and major world
  and UK cities. Every point answer is scored on one distance scale, 150 km
  (`POINT_SCALE`), whatever the place; a painted place's tolerance comes from
  its area. A prompt never names the country or region: a name shared by
  two well-known places is told apart some other way ("Where is Tripoli,
  the capital city?"). Countries are asked by name in country rounds, not here. Every text answer was checked against
  the coordinates on its English Wikipedia article, and `questions.test.ts` guards ids,
  ranges and near-duplicate spots. Photo questions are famous landmarks,
  natural and built; each image is the lead picture of the landmark's
  Wikipedia article, checked to exist on Commons at 800px or more and
  looked at when the file name gave any doubt. Several landmarks may share
  a city (the photo is the clue). Each question also names its English
  Wikipedia article (the place's `wiki`), linked from the reveal so players can read
  about the place; the titles were matched by name and checked against
  the article's coordinates, and a question without one links to a
  Wikipedia search for its label instead. Under the answer the reveal adds one
  line of interest from `facts.json`: three or four short facts per place,
  what makes it notable, trivia, or on a flag round the flag's own story. Each was researched with its source and a quote from it, then checked
  separately against that source and a second one; overstated ones were
  reworded and unsupported ones dropped. `pickFact` alternates notable and
  trivia by round, seeded by the room's code so everyone sees the same line.
  A place-name, island, lake, sea or US state round, which shows no photo while
  guessing, shows one at the reveal from `photos.json`: one Wikimedia
  Commons file per place, chosen by looking at the candidates to show a
  famous landmark or a recognisable view of the place, landscape and at
  least 1,600px wide, and checked to exist.
  It is loaded with the round's other pictures, shows on the final results
  in place of a pin, and in the headset its postcard back names the place
  and tells the fact. Country and flag rounds keep just their flag.
  A game draws the host's count of each type through the pool practice
  uses (`poolOf`, `pickRounds`), in a shuffled order, preferring questions
  at least 50 km apart. The question photo
  enlarges on click; the enlarged view zooms with the wheel or a pinch and
  pans by dragging.
- **Paint** is stored on sparse H3 hexagons (`src/paint/paint.ts`) at mixed
  resolutions. No question limits how fine it is: each brush stroke uses the
  coarsest resolution that still fits about five cells across the brush, but
  never cells closer than 3 px on screen, so painting a continent at world zoom
  writes a few hundred large cells rather than tens of thousands of tiny ones,
  and zooming in always paints finer. Intensity is a density and densities add
  where resolutions overlap. Erasing splits a coarser cell that straddles the
  brush edge into its children first, so only the part under the brush goes.
  Undo keeps up to 50 steps and 300,000 cells between them. An upload is
  compacted to 6,000 cells, merging whole sets of seven sibling cells first and
  then the finest level at a time.
- **Scoring grid** (`src/scoring/scoring-grid.ts`): each question is scored on
  one resolution: 5 for every point; for a painted place a cell edge at most a
  quarter of its tolerance, and fine enough to give it at least 200 cells, as a scattered place's tolerance comes from its total land.
  Finer paint is merged into it first, so games,
  practice, the score review and the scripts score it alike.
- **World floor** spreads a chosen share of the mass evenly over the whole
  planet. Its kernel integrals have a closed form, so it costs no cells.
- **Scoring** (`src/scoring/scoring.ts`) is the Gaussian-kernel proper scoring rule
  from the design note: `score = 500 (1 + 2A - B)` with
  `k(a,b) = 2^-(d/r)^2`, `d` the chord distance on the Earth sphere and `r`
  the answer's distance scale (below, its tolerance).
  Games and practice both use a mixture of that Gaussian at `r`, `4r` and
  `16r` with equal weights (`DEFAULT_KERNEL`), so a confident guess a few
  tolerances off still earns partial credit (818 at one tolerance, 631 at
  two, 486 at four, against 500, 63 and 0 for the single Gaussian).
  Each painted cell is treated as a Gaussian patch with the hexagon's second
  moment rather than a point mass, so a coarse cell scores like the fine cells
  it stands for: the kernel between two Gaussian patches is another Gaussian
  with a wider width and smaller amplitude. For `A`, cells much larger than
  the tolerance and near the answer are split into children first, since a
  narrow kernel can tell a peaked patch from a flat hexagon. `B` keeps the
  patch form; in the regime where a cell is a few times the tolerance it runs
  about 10% high, worth roughly 15 points, the price of not refining pairs.
  `B` is summed only over pairs within four kernel widths, using a 3D grid hash.
- **Colour theme**: "dark ops", a near-black ocean and slate land with paint
  glowing from teal to white and an amber answer marker. The theme recolours
  the basemap layers in place; two playtested alternatives (viridis, paper
  map) remain in `src/map/themes.ts` for reference.
- **Kernel options**: the single Gaussian of the design note and a
  0.5/0.3/0.2 mixture remain in `KERNELS`, for `scripts/score-case.ts` to
  compare and the server's `KERNEL`; practice always scores as games do. A
  positive mixture of Gaussians is still a valid kernel, so the rule stays
  proper and bounded. Coarse components aggregate the paint onto a grid an
  eighth of their width before the pair sum.
- **Reveal** shows the answer as a single dot, and the score.
  Country borders and place names are switched on for the reveal and off
  again for the next round, since they are hints while guessing.
  In dev mode it also shows `A` and `B` and a live "score if the answer were
  here" readout on hover.
- **Countries** (design notes and the decisions behind the scoring: [docs/country-scoring.md](docs/country-scoring.md)): in practice, the Practise panel on the front page
  chooses any of the question types; in a game, the host's mix sets how many
  rounds of each. The server holds `outlines.json` and scores country
  rounds with `scoreArea`, each guess as it is locked in; a round
  tells clients only the country's id, and a client fetches the outlines
  when a game with countries starts, to draw the country at the reveal,
  where each player's score card also says how much of the country they
  covered and how much of their paint was on it. The country's flag shows
  beside its name, guessing and at the reveal, to help players learn the
  flags. A country question ("Paint
  the whole of Germany") has an area as its answer, not a point: 152
  countries from Natural Earth's 1:50m outlines (public domain), built into
  `packages/shared/catalogue.json`, `places.json` and `outlines.json` by `scripts/build-regions.ts`, which keeps
  each country's main landmass, the islands of 1,500 km² or more chained
  to it within 500 km, and every smaller island within 500 km of those (so
  Sicily and the Aegean stay; the Canaries, Svalbard and Alaska go),
  simplifies the outlines to about 1.5 km and sets the tolerance to a fifth
  of the country's equivalent radius, sqrt(area / π). A country with
  disputed borders has the disputed land (Natural Earth's breakaway and
  disputed areas) cut out of its outline; paint there is left out of the
  score, and the reveal shows it greyed. The United States is painted
  all of it, Alaska and Hawaii too. The outlines load on demand, in their own
  chunk. Scoring (`scoreArea`) is `0.4 x shape + 0.6 x nearness`, a sum like
  the point rule's mixture of kernels, so credit for covering the country and
  for being near it add up:
  - **shape** compares the paint with the country cell by cell on its scoring
    grid, `1000 - 500 (sum (p - q)^2 / a / sum q^2 / a + 2 m^2)`
    with p and q the paint's and the country's mass in each of the country's
    cells of area a, and m the paint's mass off the country. Off the country
    only the amount counts, not where it is: that is nearness's business.
  - **nearness** is the kernel score (`scoreRegion`) under Gaussians one to
    eight country radii wide, so it sees partial coverage, spill and misses
    by how near they are.

  Paint density is not capped: how heavily each candidate is painted is how
  a player hedges.

  `scoreRegion` is the point rule with the country as the answer:
  `1000 - 500 (B - 2A + Q) / Q` with `A = <p,q>`, `Q = <q,q>`, for each
  Gaussian component on its own and then weighted, scores below 0 clamped. A
  point is the case `Q = 1`; dividing by `Q` keeps a large country on the
  same scale (an even paint of the whole world scores about 500), and each
  component needs its own `Q`, or a wide one, which sees the country as a
  compact blob with `Q` near 1, swamps the rest.

  The reveal outlines the country and frames it with the paint, and shows
  how much of the country was covered and how much of the paint was on it
  (explanation only; neither feeds the score). The goals, calibration,
  decisions and known limits are in
  [docs/country-scoring.md](docs/country-scoring.md).

## Controls

| Action              | Control                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------- |
| Pan / Paint / Erase | `1` / `2` / `3`, or the buttons                                                                               |
| Fill                | `4`, or the button (a country round on the Political map, or an island round)                                 |
| Pan while painting  | hold `Space`, or drag with the middle button                                                                  |
| Brush size          | slider, or `[` and `]`                                                                                        |
| Undo / redo         | `Ctrl+Z` / `Ctrl+Shift+Z` (⌘ on Mac), or the buttons                                                          |
| Trim sea / land     | the Trim sea button: removes paint more than ~20 km from land; Trim land, in a lake or sea round, the reverse |
| Zoom                | scroll wheel                                                                                                  |
| Submit / next       | `Enter` (practice)                                                                                            |
| List these keys     | `?`, or the keyboard button in the toolbar                                                                    |

Trim sea uses a land mask (`packages/shared/land.json`, built by
`scripts/build-land.ts` from Natural Earth's 1:10m land and minor islands):
the H3 cells about 17 km across that touch land, about 110 KB gzipped,
fetched on the first press. Most sea paint within 10 km of land stays,
and none beyond about 20 km does. It is one undoable step and says
how much it removed. A trim splits a painted cell at most two levels down, and
no finer than the mask; finer paint is kept or dropped whole. It is the
player's choice, not a free gain: a blob centred on a coastal answer loses its
sea side and can score lower, while island answers often gain. A few point
answers on a reef or islet lie further out than the mask reaches, so trimming
removes fine paint on them.

In a lake or sea round the button is Trim land instead: it removes paint
more than about 20 km from water, using a water mask
(`packages/shared/water.json`, built by `scripts/build-water.ts`, or `scripts/water-answers.ts` after adding lakes or seas): the
same-sized cells wholly on land, about 150 KB gzipped, fetched on the
first press. In a lake round a cell a quarter or more lake counts as
water too; a sea round ignores lakes, so a Baltic blob over Finland's
lakes is trimmed. A lake round on the Minimal map has no trim, which would
show where the undrawn lakes are. The land mask cannot serve: its cells touch land
rather than lie wholly on it. A lake or sea painted exactly loses nothing (a test
checks every one).

Fill appears in a round that asks for a country (whole countries and flags; not states)
when the map detail is Political. A click (a tap, on a phone) fills the
country under it with an even coat; fill several if unsure, each weighted by
its area, and click a filled one to take it off. The outline under the
pointer is the country a click would fill, dotted when it would unfill, and
the map still drags. A country scored as a shape is filled with the outline
it is scored by, on that country's own grid whatever the round asks, so
filling the right one scores about 999; any other is
filled with its land from `borders.json`, and a flag round asked as a point
scores like an even coat of the country (Russia about 880, Malta about 980).
See `packages/shared/src/paint/fill.ts`.

Fill appears in an island round too, on any map detail, and fills the island
under it: every 1:50m Natural Earth landmass from 50 km² up to Greenland's
size (`packages/shared/islands.json`, built by `scripts/build-islands.ts`,
about 100 KB gzipped, fetched on the first island round). Each is simplified
as an island answer's outline is, so filling the right island scores about 999.

The outline under the pointer is the brush footprint: the exact hex cells the next stamp will touch, at the
resolution the layer picks for that brush size and zoom, so at world zoom you see the
large cells you are about to lay down. It is dotted when erasing.
On a touchscreen one finger uses the current tool (so it paints, or pans
with the Pan tool) and two fingers always pan and zoom; a pinch that
started as a stray one-finger dab takes that paint back. Below 640px wide
(phones) the HUD becomes one column: cards at the top, the toolbar across
the bottom with icon-only tool buttons, and the map in between; the zoom
buttons go (pinch instead) and the attribution button sits above the
toolbar. While guessing, place names and man-made detail (roads, railways,
buildings, airports, urban land use) are always hidden; how much else shows
depends on the game's map detail, and on Minimal only coastlines do. The reveal turns everything but roads back
on and adds shaded relief from the public AWS terrain tiles (Terrarium
encoding, no key). The relief sits under the water layer, since the tiles
carry ocean depths too, and on Minimal and Water no terrain tiles are fetched
while guessing (the multiplayer end-to-end script checks this). Under the relief goes natural colour
(green lowlands, desert sand, white ice) from the Natural Earth II tiles the
positron style already declares on OpenFreeMap. They stop at zoom 6 and are
stretched beyond it, which the relief on top hides. Dimmed to suit the dark
theme, and likewise hidden while guessing below Physical. A lobby checkbox, remembered per device, starts each round on the Pan
tool instead of Paint.

## Developer mode

Add `?dev` to the URL (`http://localhost:5173/?dev#/solo`, or `#/solo?dev`)
for a right-hand drawer with the playtest tools: live score and the true
answer while painting (for a country: its shape and nearness scores and how
much of the paint is on and off it), A and B, score-if-here on hover, the paint distribution by blob, H3 resolution
and cell count, brush strength and world floor sliders, and connection
diagnostics online. Players never see any of this; strength and floor are
fixed for them.

In practice the drawer also collects what scores should be: paint, type what
that paint should score and why, and save, as many times a round as you like.
Export downloads them all as JSON lines, each carrying its paint and score in
the `scoring-case.ts` format. Until then they stay in the browser.

In an online game the drawer's Extra players card fills a room without
opening tabs: "Add 16 players" in the lobby seats players with no browser
behind them, and "Extra players paint" while guessing has each of them paint a
blob near the answer (up to three distance scales off, so scores vary) and lock in.
It calls `POST /api/dev/players`, which the server registers only when
`DEV_TOOLS=1`: set by the server's `dev` script, never in production.

`#/score-review`, linked from nowhere, is for tuning the scoring: a set of
32 made-up guesses (`score-review.ts`) at place names, countries, islands,
lakes and seas, and US states, seeded by the set number so every playtester
sees the same ones. A guess at a point is on the answer, near it, far off,
spread wide, hedged or scattered; one at a place painted whole is all of
it, part of it, spilling over its edge, a blob in its middle, its
neighbour, far off, wide or hedged. Most cases are one guess, with the
answer and the score practice would give it: the playtester says whether
the score is fair, from much too low to much too high (keys 1 to 5, then
Enter), optionally with what it should be and why. Eight are two guesses at
the same answer in two colours, both scores shown, and the playtester says
which deserves more. Verdicts stay in the browser until exported as JSON
lines, each carrying its cases in the `scoring-case.ts` format, so they can
be re-scored as the scoring changes.
