# Code review backlog

Findings of the whole-repo review of 23 December 2026 (at commit 613553a), to decide on one by one. Nothing here has been acted on.

The review was by reading only: no code was run. "Checked" means the code was read a second time to confirm the finding; the rest were found by one reviewer. Timing-dependent items say so.

Each item has a decision: **open** until decided, then **do**, **done** (with the commit) or **declined** (with the reason). Remove the file when nothing is open.

Paths are under `packages/` unless they start elsewhere.

## Themes

Most of the items come from a few structural causes; fixing the cause settles several items at once.

- **T1. Commands carry no context and have no pending state.** A command doesn't say which phase or round it answers, and the client has no "sent, not yet confirmed". Behind G3, U2, U3.
- **T2. "May I paint now?" lives in `PaintInput`, not `PaintModel`.** The model accepts changes from anyone at any time. Behind C2, VR2.
- **T3. The server holds connection state in three places** (Rivalis's actors, `actorsByToken`, the seats' `connected` flag) with no single rule for reconciling them when something closes late or throws. Behind SV1, SV2.
- **T4. The whole/spread/point decision is written three times** in the data-build scripts, and area scoring leans on id-keyed caches and an unwritten radius rule. Behind S1, S7, S8.
- **T5. The root `vite.config.ts` does too many jobs**, and lint overrides replace rather than merge. Behind B4, B9.
- **T6. VR's `show()`/`refresh()` split is a convention nothing checks**, and its panels have fixed capacities not tied to the game's limits. Behind VR1, VR3, VR6.

## Game and protocol (`shared/src/game`, `shared/src/protocol`)

### G1. A short disconnect ends the round for the player who dropped

- Medium. Checked. Decision: open
- `shared/src/game/game.ts:115-123` (`disconnect`), `364-372` (`settleIfEveryoneDone`); called from `server/src/rooms.ts:188-194`
- Alice is Done, Bob is painting with 40 s left. Bob refreshes or his socket drops for a second: `disconnect` settles at once, the round closes on Bob's last upload, and he returns to the reveal. At a reveal, the same blip starts the next round without him.
- Not waiting on someone who has gone is deliberate and tested (`rounds.test.ts`); the gap is that only the lobby gives any grace.
- Also order-dependent: `join` never settles. If Alice (Done) drops, then Bob drops, and only Alice returns, everyone present is done but the round runs to the deadline.
- Direction: count a dropped player as present for about 5 s (from `leftAt`), expose the expiry through `nextWakeAt`/`tick`, and settle there.

### G2. After a lapsed lobby seat, a player comes back with their old name and role

- Medium to low. Checked. Decision: open
- `client/src/game-service/online-game-service.ts:120-125` (`again()` reuses the first ticket); `shared/src/game/seats.ts:138-157`, `222-231`
- In the lobby, a player renames themselves or switches to watching, then their connection drops for over 30 s (`SEAT_GRACE`), so the seat is freed. The automatic reconnect sends the original ticket: old name, first role.
- Direction: build the comeback ticket from the latest `view.you`.

### G3. Host commands don't say which round they were meant for

- Low to medium. Decision: open
- `shared/src/protocol/client-messages.ts:33-50`; `game.ts:176-182` (`next`), `243-250` (`end`)
- End: the host opens "End game?" at a reveal, the last Ready starts the next round while the dialog is open, and confirming scores that new round: everyone who hasn't painted gets a 250 pass, counted in standings and awards.
- Next, Start, Play again: a double press, or a press as the last Ready lands, returns "nothing to advance" / "game already started" / "game is still running". See U3 for what the player sees.
- `PAINT` and `LOCK` carry no round either, so a very late one could land in the next round (unlikely).
- Direction: send phase and round index with round-scoped commands; return `OK_SAME` on a mismatch, as `lock` and `ready` already do for the same race.

### G4. Someone who joins during the last round becomes a zero-score finalist

- Low to medium. Decision: open
- `shared/src/game/state.ts` (`joiningRound`), `game.ts:202-211`, `380-382`, `457-466`; `client/src/ui/players/TakeSeat/TakeSeat.tsx`; `client/src/round/round-words.ts` (`JOINED_LATE`)
- On the last round `joinedRound` equals the round count, so they never play, though the page says "You'll play from the next question" and "Take seat" is still offered. The last reveal waits for their Ready, they appear in the standings with 0, and with three or more players they usually win the Wooden Spoon (`awards/rules/game-rules.ts` takes the lowest total without checking a round was played).
- Direction: when no round is left, admit newcomers as spectators and refuse `setRole(PLAYER)`; leave players with no rounds out of standings and awards.

### G5. A bulk rename broke the `WikiTitle` check and garbled comments

- Low. Checked. Decision: open
- `shared/src/ids.ts:72`, from commit 75022af
- Renaming `s` to `text` turned `/^(?!\s)…(?<!\s)$/` into `/^(?!\text)…(?<!\text)$/`, so titles with leading or trailing spaces pass. No bad titles in the data today; `ids.test.ts` doesn't cover `wikiTitle`.
- The same rename garbled comments: "A player'text secret seat key" and others in `ids.ts` (lines 12, 17, 25, 56, 64, 69, 77), "the game'state hints" and others in `game.ts` (269, 295, 303).
- Direction: restore `\s`, fix the comments, add a padded title to `ids.test.ts`.

### G6. Play again can repeat questions from the game just played

- Low to medium. Decision: open
- `game.ts:184-194`, `shared/src/game/round-picking.ts:32-56`
- `again` only changes the seed. Pools are small for features (40), parts of countries (39) and states (50), so two long games in a row will probably share questions. Reasoned from pool sizes, not measured.
- Direction: keep the places asked in this room and have `pickRounds` prefer others, falling back when a pool runs out.

### G7. A host alone in the lobby has about 30 s before the game code dies

- Low to medium. Decision: open
- `shared/src/protocol/config.ts:17-21`, `server/src/rooms.ts:49-53`, `205-208`
- `SEAT_GRACE` is both how long a seat is held and how long an empty lobby lives. Hosting on a phone, then switching to a messaging app to send the link, may suspend the socket; friends tapping the link then get "No game with that code". How fast phones drop a backgrounded socket was not verified.
- Direction: give an empty lobby its own grace of several minutes, keeping the lone host's seat.

### G8. The model test shares the game's blind spots

- Low. Decision: open
- `shared/src/game/game-model/model.ts:95-121`, `278-286`; `actions.ts:14-32`; `checks.ts:69-87`
- `GameModel` mirrors `Game` closely, including `join` not settling, so it agrees with the game in G1. `CONFIGURE` is never generated, and with five tokens the player and spectator limits are never reached.
- Direction: add rules that don't depend on the model (no waiting phase continues while everyone present is done; a guessing view never contains the answer; everyone in the final standings played a round); generate `CONFIGURE`; make seat limits adjustable so small games reach them.

## Scoring, paint, awards and data builds (`shared`)

### S1. Cyprus's disputed north is never cut out

- Medium. Checked (the dispute is applied only in the paint-whole branch). Decision: open
- `shared/scripts/build-regions.ts:131` (`DISPUTED`), `341-355`; result in `shared/places.json` (Cyprus has no `disputed` field)
- `DISPUTED` lists Northern Cyprus and says paint there "neither scores nor costs", but disputes are applied only in the `if (!why)` branch. Cyprus is under 10,000 km², so it takes the `spreadLand` branch, which ignores them. Painting the whole island on the country or flag round counts about a third of the paint as off the country: around 80 points by the documented formula (not measured).
- Direction: apply disputes before choosing whole, spread or point; fail the build if a `DISPUTED` entry goes unused.

### S2. Bullseye ("dead centre") is awarded on the speed-boosted score

- Medium. Checked. Decision: open
- `shared/src/awards/rules/round-rules.ts:4-15`; `shared/src/scoring/round-scoring.ts:81`
- The facts carry only the multiplied score, and Bullseye needs 950. With the speed bonus on, an accuracy of 640 locked in within 3 s becomes 960 and wins it, ahead of a slower true 955.
- Direction: add `accuracy` to the painted facts and use it for Bullseye.

### S3. Trim to hint can freeze the tab on tight landmarks after broad painting

- Medium. Likely, not measured. Decision: done (1ec112f: a trim splits at most two levels)
- `shared/src/paint/land.ts` (`keepCells`, `cellToChildren(h, target)`); called from `shared/src/hints.ts:126`
- Landmarks with 3–5 km tolerances (Buckingham Palace, Tower Bridge, Big Ben, the Tower of London) have a finest resolution of 8. The default brush at world zoom lays resolution-3 cells; every one the 30–50 km band crosses splits into 16,807 children, several hundred thousand in all, then drawn and copied into undo history. The existing test uses a 150 km tolerance.
- Direction: cap the split resolution relative to the band's width, or have `keep` answer inside/outside/straddling and refine only straddling cells, as `erase` does.

### S4. One very coarse painted cell expands to about 820,000 entries when scored

- Medium. Expansion certain, effect on the server not measured. Decision: done (e577833)
- `shared/src/paint/paint-wire.ts:34-56` (accepts any H3 resolution); `shared/src/scoring/regions.ts:367-392` (`paintMass`); `shared/src/scoring/disputed.ts:61`
- Areas with a 10 km tolerance are scored at resolution 7. A resolution-0 cell overlapping one becomes 7⁷ = 823,543 strings, areas and map entries, three times per scoring (`scoreArea`, `regionFit`, `regionMisfit`). A 20-byte paint message plus Done triggers it; unlock and lock repeats it.
- Close to "server scoring cost", declined earlier. Raised because the concern here is memory on the 512 MB machine, from one tiny message.
- Direction: don't list the children: look up which of the area's own cells sit under the coarse cell, give them their share, and add the rest as one off-country lump (this also speeds up honest big-brush paint). Or refuse cells more than a few levels coarser than the question's resolution, after checking the coarsest a real client sends.

### S5. The eraser skips cells when H3 can't compute a grid distance

- Low to medium. Code path checked; which places are affected is not known. Decision: open
- `shared/src/paint/paint.ts:92-100` (`safeGridDistance`), and `erase`: `if (ring === undefined || ring > rings) continue`
- `stamp` uses `gridDiskDistances`, but `erase` uses `gridDistance`, which H3 says can fail for cells far apart or across a pentagon. Those cells are treated as outside the brush, so very large erasers (VR allows a 3,000 km radius) or erasing near a pentagon could leave cells behind, and repeating the stroke doesn't help.
- Direction: build a cell-to-ring map from `gridDiskDistances`, as `stamp` does; test near a pentagon and at 3,000 km.

### S6. Paint only on disputed land is scored as a pass but handled as a guess

- Low. Decision: open
- `shared/src/scoring/regions.ts` (`scoreAnswer`); `shared/src/scoring/round-scoring.ts:67-91`
- `scoreAnswer` returns the 250 pass score; `scoreRound` checks only whether paint was submitted, records a painted guess and applies the speed bonus. On Morocco, painting only Western Sahara and locking in at once gives 375, though a pass is meant never to earn the bonus.
- Direction: have `scoreAnswer` return an explicit pass result and let `scoreRound` branch on it.

### S7. The paint-whole, spread or point decision is written three times

- Medium (design). Decision: open
- The main loops of `shared/scripts/build-regions.ts` and `build-features.ts`, and `build` in `build-parts.ts`
- Each repeats the area, `keptParts`, kept share, `spreadLand` and point-tolerance steps, and they have drifted: countries try `spreadLand` only when small, states and parts also when scattered, and only one country branch handles disputes (S1).
- Direction: one function in `outline.ts` taking the land and any disputed land and returning whole, spread or point; the scripts supply only names and overrides.

### S8. Area scoring relies on hidden caches and an unwritten "tolerance = radius / 5" rule

- Medium (design). Decision: open
- `shared/src/scoring/regions.ts` (`boxes`, `answers`, `regions`); `disputed.ts` (`cached`, and a second copy of `overlaps` and child-splitting); `round-scoring.ts` (`5 * answer.tolerance`); `review-painting.ts` (`R = 5`)
- Four module-level caches are keyed by outline id, so `calibrate-regions.ts` invents ids to avoid stale hits. `spreadLand` sets tolerance from reach with a 10 km minimum, so the one-fifth rule is false for small island groups, and "Wrong House" distances and review guesses are scaled wrongly for them.
- Direction: one prepared-area object (cells, ancestors, disputed cells, kernel answer, an explicit `radius`) passed through scoring, with `paintMass` computed once.

### S9. Someone who passes every round wins Beige

- Low. Decision: open
- `shared/src/awards/rules/game-rules.ts` (`beige` uses `played`, not `painted`)
- A player who walks away for four or more rounds scores 250 each time, has zero deviation and beats every steady player: "never went above 250 or below 250".
- Direction: use painted rounds, as `rollercoaster` does.

### S10. Several awards settle ties by seat order

- Low. Decision: open
- `game-rules.ts` (`woodenSpoon`, `soNear`, `bottledIt`, `hiveMind`), `round-rules.ts` (`wrongHouse`)
- `top` deliberately gives nobody an award on a tie, but these rules bypass it: of two players tied for last, one is told they came last.
- Direction: require a sole last or sole second place; for Bottled It, pick the latest lead.

### S11. Data builds download Natural Earth from its `master` branch

- Low. Not checked. Decision: open
- `shared/scripts/build-regions.ts:61` and siblings
- A rebuild may not reproduce the committed data files.
- Direction: pin the download to a tag or commit.

## Server (`packages/server`)

### SV1. A room leaks forever if a replaced connection closes after its replacement

- Medium. Checked by reading; not reproduced. Decision: open
- `server/src/rooms.ts:188-209` (early return at 191, empty check at 195)
- A phone changes network and the heartbeat opens connection B. The server kicks dead socket A, but ws waits up to 30 s for its close handshake. The player leaves within that time: B's `onLeave` sees `actorCount === 1`, so it neither arms the empty timer nor destroys the room. A then closes and hits the "superseded" early return. Nothing ever destroys the room; `whereabouts_rooms_open` stays too high.
- "a second tab replaces the first" (`seats.iwbt.ts`) covers only the old socket closing first.
- Direction: decide emptiness from `actorsByToken.size`, or run the empty check on every leave; add a spec with a `RawSocket` that never completes its close.

### SV2. Exceptions in room handlers are nearly invisible

- Medium. Decision: open
- `server/src/rooms.ts:225-245`, `155-186`; `app.ts:237`; `vendor/WSTransport.ts:275-282`, `315-319`
- Messages: Rivalis's `Room.handleMessage` catches what a listener throws and logs only `error.message`: no stack, no code, no count. `HANDLE_MESSAGE_REJECTED` counts only rejections that escape Rivalis, which these never do. A scoring bug on lock would leave "Server errors per hour" at zero and the player with no reply.
- Joins: a throw in `onJoin` is logged at debug, which production drops; the seat stays `connected: true` with no actor behind it, so rounds wait for it.
- Leaves: a throw in `onLeave` skips arming the empty timer.
- Direction: one guard in `GameRoom` around message, join and leave, as the timer has: count, log `err`, send the player an error, and undo the seat on a failed join.

### SV3. If a room's tick throws, the round never ends

- Low to medium. Checked. Decision: open
- `server/src/rooms.ts:319-334`
- The catch counts and logs but doesn't re-arm the timer, so the game stays in GUESSING past its deadline until something else triggers a broadcast. If one player's paint makes scoring throw every time, the host's End throws too.
- Direction: retry a limited number of times, then close the room with a reason; or score each player in isolation so one bad paint counts as a pass.

### SV4. Unknown API paths return the home page with status 200

- Low. Checked. Decision: open
- `server/src/app.ts:189-191`
- The not-found handler covers every method and path except `/assets/`, so a POST to a misspelt `/api/...` looks successful. The dev-players "has no endpoint" spec gets its 404 only because it runs without a `staticDir`.
- Direction: 404 for `/api/` and for anything other than GET or HEAD.

### SV5. An out-of-range `at` makes the telemetry endpoint return 500

- Low. Decision: open
- `server/src/client-telemetry/client-telemetry-route.ts:93`; `shared/src/protocol/client-telemetry.ts:47`
- `z.number().int()` allows up to 9.007e15, `Date` stops at 8.64e15, so `toISOString()` throws. Anyone can use it to add stack traces and `request_failed` counts to the server-error graph, within the rate limit.
- Direction: `.max(8.64e15)` on the schema.

### SV6. The clock, question bank and config are process-wide state, while telemetry is injected

- Low to medium (design). Decision: open
- `server/src/rooms.ts:79-87`, `362-367`; `environment-app.ts:17`; `test-support/in-process-server.ts`
- `gameRoomFor(telemetry)` already passes a dependency to rooms Rivalis constructs, but the other three go through the mutable `configureGameRooms`. Two apps in one process share a clock and config; the test fixture's cleanup resets only the clock.
- Direction: `gameRoomFor({ telemetry, clock, bank, config })` through `AppOptions`; delete the global.

### SV7. Rate limiting is written three times and has drifted

- Low (design). Decision: open
- `server/src/address-limiter.ts:49-95`; `client-errors/token-bucket.ts`; `client-errors-route.ts:45-72`; `client-telemetry-route.ts:69-83`
- `AddressLimiter` reimplements `KeyedTokenBucket`'s refill, sweep and log-once logic, and the two routes each copy the per-address-then-global flow. Drift so far: dropped error reports are counted in metrics but dropped telemetry batches are not; when the global limit trips, the client-errors message names one innocent address.
- Direction: one "ingest limit" helper that returns which limit refused; build `AddressLimiter` on the bucket.

### SV8. Player log lines use the wrong name, or none

- Low. Decision: open
- `server/src/rooms.ts:189-190`, `271-279`
- Removing an offline player logs "undefined was removed" (the name comes from the live connection). After a rename, "left" and "removed" lines show the ticket's name.
- Direction: have `Game.identify` return the name; read it before the kick.

### SV9. The reveal is serialised once but copied for every recipient

- Low. Impact not measured. Decision: open
- `server/src/rooms.ts:292-299`
- `sentReveal` stores a string, so Rivalis converts it to bytes per actor and copies it into a frame: at the documented maximum (about 1.5 MiB, 48 recipients) about 72 MiB of frames plus as much in short-lived buffers.
- Direction: store a `Uint8Array`; the load test's budget mode would show whether it matters.

### SV10. Small tidy-ups in the vendored transport

- Low. Decision: open
- `server/src/vendor/WSTransport.ts`: its header doesn't list the added `onHandleMessageRejected` hook; `clientAddress` is app code the HTTP routes import from the vendored file.
- `server/src/app.ts:72`: a comment reasons from a 256 MB machine; `fly.toml` has 512 MB.

## Client core (`client/src` outside `screens`, `ui`, `vr`)

### C1. A failed download of any lazy chunk reloads the page, even when the player is only offline

- Medium. Checked (the listener reloads on any `vite:preloadError`). Decision: open
- `client/src/net/stale-build.ts:22-26`; `client/src/flags/flags.ts:19-26`
- Vite raises `vite:preloadError` for any failed dynamic import, not only a file missing after a deploy. The connection drops mid-round and the player presses Trim sea for the first time, or the next flag preloads: the page reloads while offline into the browser's error page, losing unsent paint (in practice, the whole run).
- If a reload already happened within the last minute, `flagUrl` instead caches `undefined` for the page's life: that flag round shows no flag and offers no retry.
- `fetchBuildJson` in the same file does it properly (reloads only on a 404).
- Direction: before reloading, confirm the build is stale (fetch the failed URL or `index.html`); don't cache a failed flag load.

### C2. Trim applies after its mask loads, without rechecking anything

- Medium. Checked. Decision: open
- `client/src/paint/paint-commands.ts:20-24`; `client/src/paint/paint-model.ts:240-266`; `client/src/ui/map/paint/Trim.tsx:25-32`; `paint-view.ts` (`queue`)
- The first press downloads a 370–550 KB mask, then trims whatever paint exists.
  - Done pressed while it loads: the map shows trimmed paint, but the server scored the untrimmed paint.
  - Reveal arrives while it loads: `queue()` draws only the player's own layer, replacing everyone's paint for the rest of the reveal.
  - Next round has started: the trim hits the new round's paint, possibly with the wrong mask.
- Direction: after the await, do nothing unless painting is still enabled and the layer is the same one; put it in `trimPaint` or the model so VR gets it too (theme T2). Preloading the mask would narrow the window.

### C3. A single tap with a finger probably paints twice

- Medium. Likely; needs a real device. Decision: open
- `client/src/paint/paint-input.ts:61-75`
- `onTouchStart` begins a stroke. Its `event.preventDefault()` is MapLibre's, and MapLibre listens to `touchstart` passively, so the browser still sends its emulated `mousedown` after a tap and `onDown` begins a second stroke: double weight, two undos. The file guards against the emulated `mousemove` (line 87) but not `mousedown`. `touch.iwft.ts` covers only a drag and a pinch.
- Direction: ignore `mousedown` when `this.hovering` is false; add a tap test (one undo step).

### C4. Double-click zoom and shift-drag box zoom stay on while painting

- Medium. Checked (nothing in the client mentions `doubleClickZoom` or `boxZoom`). Decision: open
- `client/src/map/map.ts:42-54`; `client/src/paint/paint-input.ts:253-257`
- Only `dragPan` is switched off for a paint tool. Two quick dabs in one place (how you add weight) also zoom the map; with Fill, a double-click fills, unfills and zooms; shift-drag leaves one stamp then zooms to the box.
- Direction: disable both in `applyInteraction` whenever a paint or fill tool is active.

### C5. A saved question mix is dropped whenever a question type is added

- Medium. Checked. Decision: open
- `client/src/settings/host-setup.ts:78-83`; `shared/src/protocol/config.ts:54-55`
- `MixSchema` is a zod 4 record over an enum, which requires every key. `renamedMix` fills missing types only for mixes saved under the old lower-case names; one saved under today's names before `PART_OF_COUNTRY` was added (8 November) fails, and the host silently gets the default mix.
- Direction: always pass saved mixes through `mixOf`; test one with a missing current key; add it to the question-type checklist in `docs/code-map.md`.

### C6. Pinch-zooming throws away Redo

- Medium to low. Decision: open
- `client/src/paint/paint-model.ts:276-297`, `310-315`
- A pinch usually starts with one finger, which begins a stroke; `pushHistory` empties the redo stack and `abandonStroke` restores the paint but not that stack. Undo, pinch to look closer, and Redo is greyed out. The "leaving nothing to redo" test starts with an empty redo stack.
- Direction: record history on the first stamp that is kept, or save and restore the redo stack around an abandoned stroke.

### C7. The app doesn't start where browser storage is blocked

- Medium to low. Checked for line 22. Decision: open
- `client/src/settings/settings.ts:22`, `149`, `178`
- `storage: Storage = localStorage` is evaluated outside the `try`, and `sessionStorage` is read directly as the module loads. Where storage is refused, either throws, the module fails and the page stays blank. The `/* storage unavailable */` catches show the case was meant to work.
- Direction: pass `() => localStorage` and call it inside the `try`.

### C8. A reconnection attempt that hangs has no timeout

- Low to medium. Likely; browser timeouts not measured. Decision: open
- `client/src/net/heartbeat.ts`; `client/src/game-service/online-game-service.ts:127-145`
- The heartbeat starts only once connected, and Rivalis sets no limit on opening a socket. If a phone's packets are silently dropped during the attempt, the client waits on the browser's own timeout, which can take much of a round; the `online` and `visibilitychange` checks aren't listening then.
- Direction: abandon an attempt after 5–8 s; retry at once on `online` or when the page becomes visible.

### C9. Paint shortcuts ignore modifier keys, and Space can stick

- Low. Decision: open
- `client/src/keyboard/shortcuts.ts:44-50`; `client/src/paint/paint-input.ts:120-131`, `154-159`
- `1`–`4`, `[` and `]` match with Cmd or Ctrl held, then call `preventDefault`: Cmd+[ (Back) shrinks the brush. If the window loses focus while Space is held, the `keyup` never arrives and painting stays off until Space is pressed again.
- Direction: reject Cmd and Ctrl (allow AltGr, which German layouts need for `[`); clear `spaceHeld` on window `blur`.

### C10. Settings save their default on every visit

- Low (design). Decision: open
- `client/src/settings/settings.ts:32-38`, `57-63`
- The saving effect runs at load, so every visitor stores today's defaults as if chosen, and a later change of default never reaches them. The comment on `soloKernelId` describes this exact problem.
- Direction: skip the effect's first run unless a migration changed the value.

### C11. Small leaks in the `GameService` seam

- Low (design). Decision: open
- `PracticeDev` uses `instanceof PracticeGameService`; screens must each remember to check `online`; practice publishes a new view after every paint upload, which online play doesn't; `window.testHooks` ships in production and `paint-upload.ts` would throw if it were missing.

## Screens and UI (`client/src/screens`, `client/src/ui`)

### U1. Watchers are told "The game was full" when they chose to watch

- Medium. Decision: open
- `client/src/screens/multiplayer/Multiplayer.tsx:58` (the only writer of `askedToWatch`); `screens/lobby/invite/RoleSwitch/RoleSwitch.tsx:26`; `screens/lobby/Lobby/Lobby.tsx:118` (VR); `src/round/round-words.ts:16`
- Pressing "Just watch" in the lobby calls `game.setRole(SPECTATOR)` but never sets `askedToWatch`, so when the game starts they read "The game was full, so you're watching". A watcher who refreshes gets the same. `lobby-watching.iwft.ts` walks the lobby case without checking the note.
- Direction: have the server put the reason in the spectator's view; failing that, set the signal wherever the role is chosen and persist it with `joinedCode`.

### U2. Quick taps on the lobby's question steppers lose changes

- Medium. Decision: open
- `client/src/ui/setup/MixEditor/MixEditor.tsx:53`; `screens/lobby/setup/HostSettings/HostSettings.tsx:28`; `src/settings/host-setup.ts` (`configureAsHost`)
- Each tap sends a whole mix built from the last server view. Two taps on + within one round trip both send `n+1`; + on Landmarks then + on Flags sends a second mix without the landmark. The wrong mix is also saved as the host's setup.
- Direction: a pending config in the service that patches build on, cleared when the server's view catches up; or send per-type changes (theme T1).

### U3. A double press on Start, Next round or Play again leaves a raw server error on screen

- Medium to low. Likely. Decision: open
- `screens/lobby/setup/SetupPanel/SetupPanel.tsx:44`; `screens/reveal/RevealButtons/RevealButtons.tsx:32`; `screens/results/Results/Results.tsx:92`
- The second press arrives after the phase has moved on; the error arrives after the new state, so `lastError` stays until the next broadcast, which in a round can be until someone presses Done. `ConnectionNote` shows it on the map.
- Direction: settled by G3 (stale commands return `OK_SAME`).

### U4. Trim's result message is invisible on phones and most tablets

- Medium to low. Decision: open
- `client/src/ui/map/paint/ToolLabel/ToolLabel.module.css`; `Trim.tsx:44`; `TrimToHint.tsx:26`
- The note ("Trimmed 12%", "None at sea", "Try again") is rendered inside `ToolLabel`, which is visually hidden below a 1100px container and on phones. With nothing to trim, or a failed mask load, the button appears to do nothing.
- Direction: show the note outside `ToolLabel`, for example in the toolbar's note line.

### U5. The HUD ignores side safe areas on a phone held sideways

- Medium to low. Likely; not seen on a device. Decision: open
- `client/index.html:5` (`viewport-fit=cover`); `client/src/ui/map/Hud/Hud.module.css` (`.top`, `.right`, `.bottom`)
- `safe-area-inset-bottom` is used only inside the 640px phone query, and the left and right insets nowhere. A modern iPhone in landscape is wider than 640px, so the notch would cover part of the question card or players panel, and the toolbar would sit in the home indicator area.
- Direction: fold the insets into the HUD's offsets at every width, and into `kit.page`.

### U6. Tied players are given different places, and one is declared the winner

- Low. Decision: open
- `screens/results/Results/Results.tsx:38`, `44`, `49`, `82`; `screens/results/Standings/Standings.tsx:32`
- `finalStandings` breaks ties by name and the page uses the array index as the place: if Ann and Bob both pass every round, "Ann wins" with gold and silver. During play, `rankAmong` gives ties the same rank.
- Direction: put `rank` in `FinalStanding`; derive medals and the winner line ("Ann and Bob tie") from it in a pure function.

### U7. The end-of-round timer isn't corrected when the clock estimate is

- Low. Likely. Decision: done (`InGame` checks the clock every 100 ms; `net/server-clock.ts` reads it)
- `screens/InGame/InGame.tsx:81-86`
- `clockOffset` improves as samples arrive and `Countdown` reads it live, but the `timeUp` timeout is set once without the offset in its dependencies. If the first state was handled 800 ms late, the countdown reaches 0 while painting continues for 800 ms, using most of the 1 s grace for the final upload.
- Direction: add the offset to the effect's dependencies. (Separate from the parked clock-sync question.)

### U8. "Copy link" can fail silently

- Low. Decision: open
- `screens/lobby/invite/InviteButtons/InviteButtons.tsx:15-20`
- With no clipboard (http on a LAN address) nothing happens; a refused write is an unhandled rejection reported as a client error; "copied" is tracked before the outcome is known; the label stays "Link copied" for good.
- Direction: reuse the approach in `solo/CopyCase/CopyCase.tsx` (fallback, timed reset).

### U9. A malformed code on the front page does nothing

- Low. Decision: open
- `screens/Home/Home.tsx:111-121`; `src/router.ts:45`
- "AB-1" passes the length check, `parseRoute` rejects it, and the player stays on Home with no message; the name and watch handoffs stay set for the next game entered.
- Direction: enable Join only when `RoomCodeSchema` accepts the code.

### U10. Practice can build the map twice

- Low (design). Decision: open
- `screens/solo/Solo/Solo.tsx:19-25`
- While outlines load, Solo mounts a `MapView` just to hold the loading card; `PracticeGame` then replaces it, so MapLibre's WebGL context and style are set up twice.
- Direction: show the loading card on a plain page, or keep one `MapView` above both.

### U11. Repeated pieces, and untested logic inside components

- Low to medium (design). Decision: open
- Dialogs: `ConfirmDialog`, `Shortcuts`, `Lightbox` and `LookalikeCompare` each repeat the same portal, `<dialog>`, cancel, backdrop-click and lint-disable code; one `ModalDialog` would hold it.
- Award text: `Awards.tsx:30-43` parses it again, though the tested `awardParts` in `results-table.ts` does the same job (only VR uses it).
- `PartsLine` exists in both `solo/PartsLine.tsx` and `reveal/RoundResultsDev.tsx`.
- VR views for Home, Lobby and Results are built inside components with no unit tests; the in-game one is a tested pure function in `vr/view/`.

## VR (`client/src/vr`)

### VR1. An answer outline that loads after the reveal opens never appears in the headset

- Medium (the late load itself is uncommon). Decision: open
- `client/src/vr/index.ts:200-211`; `vr/view/view.ts:175`; `ui/VrButton/VrButton.tsx:44-55`
- `VrReveal.answer` is "undefined while an area's outline loads", but `AnswerMarker.show`, the framing and the picture card are updated only in `Vr.show()`, which reruns only when `sceneOf` changes, and `sceneOf` leaves the answer out. When the outline arrives only `refresh()` runs. The page draws the outline; the headset shows no answer for the whole reveal. A fact that arrives late never reaches the back of the postcard, for the same reason. Practice is unaffected.
- Direction: move "show answer" and "show picture" into `refresh()`, each skipping work when its input is unchanged, as `HintMarker` and `FlagPins` do (theme T6).

### VR2. The eraser's tip can rub out paint with no undo step

- Medium. Decision: open
- `client/src/vr/spray/stroke.ts:19-24`; `vr/spray/spray.ts:210-211`; `vr/hands/hands.ts:97-122`
- `strokeTool` returns undefined whenever either hand's ray is on a menu, but `HandTool.update` checks `touching()` before `blocked`, so it still rubs: `paint.stamp` runs without `beginStroke`. No snapshot, no eraser sound; Undo then takes back the rub and the previous stroke together, and Redo can restore an older state and lose the rub.
- Direction: one function deciding per hand whether it will paint, or begin the stroke at the first actual stamp; unit test with `touching: true, onMenu: true`.

### VR3. The headset's score table and results board don't fit the 24-player limit

- Medium. Board overlap worked out from layout numbers, not seen. Decision: open
- `client/src/vr/scores/scores.ts:36-41` (`TABLE_ROWS = 18`); `vr/scores/board.ts:123-126`; `shared/src/protocol/config.ts:12` (`MAX_PLAYERS = 24`)
- With 17 or more players the reveal needs 19 to 26 rows: "Hide paint" is always cut off, and from 18 players some players are, so the host can't remove them or make them host from VR. The lobby table also lists watchers, so it overflows sooner. On the results board, 24 players get about 30 px each for scores drawn at 38 px; three-digit scores overlap from roughly 10 players.
- Direction: page the table or pin Everyone and Hide paint and scroll the players; scale the board's text or show the top players plus you; derive the row count from `MAX_PLAYERS` or test against it.

### VR4. The last round's paint stays on the globe through the results, the next lobby and Home

- Low to medium. Likely. Decision: open
- `client/src/vr/paint-redraw.ts:55`
- `maybeRedraw` returns early when there is no round, so nothing clears the mesh, though the answer, hint, borders and colour are all cleared.
- Direction: draw empty paint when the round is undefined.

### VR5. One failed flag-atlas download turns off "Show all flags" in VR until reload

- Medium to low. Decision: open
- `client/src/vr/globe/flag-pins.ts:55-64` (`atlas ??=`), `284-295` (`materials ??=`), `159`
- Both promises are cached even when rejected, and `void this.build(pins).then(...)` has no rejection handler.
- Direction: use the `once` helper (`data/load-once.ts`), which forgets failures; report the failure as `Picture` does.

### VR6. "Leave game" disappears from the menu for a host who is watching

- Low. Decision: open
- `client/src/vr/view/game-vr-view.ts:84-98`; `vr/menu/menu-panel.ts:6` (`MORE = 4`), `59`
- A watching host points at a connected player: Play from the next question, Remove, Make host, End game, Leave game. The panel has four buttons; the fifth is silently dropped. The "puts Leave game last" test checks the list, not what the panel holds.
- Direction: a fifth button, or a fixed slot for Leave; assert no view produces more than `MORE` actions.

### VR7. The headset leaves out things the page tells players

- Low to medium (parity). Decision: open
- Speed bonus: the page shows a live `SpeedMeter` and "N for accuracy, ×F for speed" (`ui/round/RevealCards.tsx:51-54`); VR shows neither, and `VrScore` (`vr/view/vr-round.ts:56`) has no speed field.
- Offline: the page disables Hint and Keep editing when offline; VR's `useHint` and `unlock` (`vr/view/game-vr-view.ts:143-147`) don't check `online`, and the press is dropped silently.
- Picking a player at the reveal: the page re-frames on their paint; VR only redraws, so a guess on the far side of the globe looks like nothing happened.
- Direction: put speed, and whether each action is enabled, in the shared `round-model`; call `turnToward` when the pick changes.

### VR8. The timeout for switching passthrough is never cancelled

- Low; narrow window. Decision: open
- `client/src/vr/session.ts:90-98`
- "See your room", then switching back just under 5 s later: the first switch's timer can fire while the second session is opening, see `NonImmersive` and call `ended()`. The button label is then wrong and the next press asks for the mode already showing.
- Direction: keep the timer handle; clear it when a session opens or a new switch starts.

### VR9. A refused headset session fails silently

- Low. Decision: open
- `client/src/vr/index.ts:187-191`; `vr/session.ts:56-59`; `ui/VrButton/VrButton.tsx:101-105`
- IWSDK's `launchXR` catches a rejected `requestSession` and only logs; `VrButton` clears its overlay before calling `enter`, so a refused permission looks like a dead button, and no client error is sent.
- Direction: reuse the switch timeout for the first launch and show the existing FAILED overlay.

### VR10. `VrPaintsType.OWN` is no longer used by the app

- Low (design). Decision: open
- `client/src/vr/view/view.ts:86-101`, with branches in `vr/reveal.ts`, `vr/shown.ts`, `vr/paint-redraw.ts`
- Since practice moved onto the game screens, only tests create this variant.
- Direction: drop the union; make `paints` a plain list.

### VR11. Not checked: possible issues only a headset would show

- Decision: open
- Entering VR during a reveal: the globe turns to the answer only if the first XR frame has placed the scene before Preact's effect runs.
- Panel positions after a passthrough switch (the scene isn't placed again).
- `framing` spreads every painted cell into one `Math.max(...)` (`vr/reveal.ts:46`), which could reach the engine's argument limit on very large reveals.

## Build, CI and tests

### B1. CI deploys an image that has never been started, and it omits missing files silently

- High. File list checked; Fly's behaviour after a failed start not verified. Decision: open
- `flake.nix:79-80`; `.github/workflows/ci.yml:44-98`; `server/src/environment-app.ts:15`
- The Nix install step copies a hand-written list (`src dist catalogue.json places.json outlines.json photos.json`), and `[ -e … ] && cp` skips anything absent. `shared/src/catalogue/lookalike-flags.ts` imports `lookalike-flags.json`, which isn't on the list; only client code imports that module today. If server-reachable code starts to, every check passes from the source tree and the deployed server crashes at start, on the only machine.
- Second hole: if `dist` is missing the server runs API-only and `/api/health` still returns ok, so CI's live check would pass with no site.
- Direction: in the `image` job, start the built package and fetch `/api/health` and `/` before pushing; copy `packages/shared/*.json` by glob; fail if `dist` is absent.

### B2. Uncaught page errors don't fail any iwft, e2e or screenshot test

- High. Checked. Decision: open
- `client/browser/tests/support.ts:42-45`; `client/browser/pages/Tab.ts:71-77`
- `pageerror` and `console.error` are only printed, and the app's own error reports are intercepted and answered 204. An exception in an effect or handler that leaves the asserted elements in place gives a green run. Only `prod.e2e.ts` checks for errors.
- Direction: a tab fixture that fails the test at teardown on any `pageerror` or `UNCAUGHT`/`UNHANDLED_REJECTION` report, with specs declaring expected ones.

### B3. An older commit can be deployed over a newer one

- Medium. Likely. Decision: open
- `.github/workflows/ci.yml:101-107`
- The `deploy` concurrency group stops overlap but doesn't enforce order. Push A, then B within the roughly 3-minute run, with A's runner slower: B deploys, then A deploys over it, and A's live check passes against A's own SHA.
- Direction: before `fly deploy`, skip if `github.sha` is no longer the head of `main`.

### B4. The iwft import ban is dead: a later lint override replaces it

- Medium. Checked from the config; the linter was not run. Decision: open
- `vite.config.ts:461-462`, overridden at `491`
- The first block bans `e2e-tab.ts` and the `check`/`until` helpers in `*.iwft.ts`; the later block sets `no-restricted-imports` again for `browser/tests/**/*.iwft.ts`, replacing the options. No spec breaks the rule today.
- Direction: merge the `@playwright/test` restriction into `browserImports(...)`; see B9.

### B5. Browser tests leave their tabs running into the next test

- Medium. Leak certain, effect likely. Decision: open
- `client/browser/tests/support.ts:38`; `client/browser/tests/vr/vr-support.ts:74-77`; `client/browser/game-server/game-server.ts:73-78`
- `openTab` calls `browser.newContext()` on the worker-scoped browser, and Playwright doesn't close leftover contexts. Only the VR and load-failures specs call `closeAllTabs`; other specs leave software-rendered maps running, with sockets retrying a closed server.
- Direction: make tab creation a test-scoped fixture that owns its contexts: save coverage, close the contexts, then let the server close. Also the natural home for B2.

### B6. `task coverage` drops all page coverage from the VR and load-failures specs

- Medium. Decision: open
- `client/browser/coverage/page-coverage.ts:25`; `coverage-test.ts:10-16`
- Playwright runs `afterEach` before fixture teardown, so the tabs are already closed when `savePageCoverage` runs, and it silently filters closed pages. The report understates `client/src/vr`.
- Direction: fixed by B5's fixture; until then, save coverage inside `closeAllTabs`.

### B7. Browser specs draw different questions each run

- Medium. Randomness certain, flakes likely rare. Decision: open
- `client/browser/game-server/game-server.ts:74`; `client/src/game-service/practice-game-service.ts:82`
- Commit 48e1fd6 froze the server tests' clock because clock-seeded draws failed CI, but the `game` fixture still runs on real time and practice seeds from the browser's clock. Example: in `solo.iwft.ts`, a hint band covering all the paint makes the trim add no undo step, and the "mass exactly as before" check fails.
- Direction: a fixed seed for the fixture's games, separate from the clock; pin the practice seed through an init script or test hook.

### B8. `deadline.iwft.ts` gives a page reload an 8-second real-time budget

- Low. Likely. Decision: open
- `client/browser/tests/deadline.iwft.ts:37-40`
- If the reload takes longer than the 8 s left on the clock, `waitForCountdown(2)` still passes at 0 but painting is locked, so the paint assertion fails.
- Direction: control Bob's page clock, as `sound.iwft.ts` does with `installClock` and `fastForward`. (Related to the queued "deadline test hook" question.)

### B9. The root `vite.config.ts` does too many jobs

- Medium (design). Decision: open
- `vite.config.ts:1-686`
- Test config, format config, about 200 lint rules, custom selectors and about 20 overrides. Because overrides replace options, each block restates every inherited restriction by hand (B4).
- Direction: move lint into `lint/config/` with one function that builds the full restriction list per file kind; a small test that resolves the rules for one sample path of each kind.

### B10. The deploy token is exposed to every step of two jobs, including a third-party action on a movable tag

- Medium. Checked for the deploy job. Decision: open
- `.github/workflows/ci.yml:49-50`, `66`, `108-109`, `123`
- `FLY_API_TOKEN` is set at job level, so `DeterminateSystems/nix-installer-action@v23` can read it; the workflow has no `permissions:` block.
- Direction: set the token only on the token-check, push and deploy steps; pin third-party actions to commit SHAs; add `permissions: contents: read`.

### B11. "Shared has no I/O" is documented but not enforced, and client `data/` depends on `vr/`

- Low (design). Decision: open
- `lint/boundaries/boundaries.ts:26-41`; `shared/tsconfig.json`; `client/src/data/preload.ts:9-10`; `client/src/data/borders.ts:20`
- The boundary rule only looks at workspace packages and shared compiles with Node and DOM types, so a `node:fs` import in shared would pass (there are none today). `data/` imports VR modules, including a type from `vr/globe/flag-pins`.
- Direction: ban `node:*` in non-test `shared/src`; move `VrFlagPin` and `vrPhotoUrl` into `data/` or `flags/`.

### B12. Docs have drifted, and CI builds the client twice

- Low. Decision: open
- `docs/code-map.md` lines 48, 49 and 82 name `practice-vr-view.ts`, `practice-run.ts` and `screens/Lobby.tsx`, none of which exist; the server section omits telemetry, client errors and test support.
- `README.md` lines 83 and 86 show old script arguments for `vr` and `prod`; line 35 says client components are unit-tested, which the project rules forbid.
- `pnpm check` already ends with `vp build`, and `ci.yml:36` builds again.
- Direction: a small test that every path in the code map exists; drop one build.
