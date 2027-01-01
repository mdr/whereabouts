# Code map

Where things live, and the steps for the changes that touch several of them.

## Shared (`packages/shared`): model, scoring, game logic, protocol

No I/O; the same code runs in the browser and on the server.

| Module                                                                                     | What it holds                                                                                                                                              |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalogue.json`, `src/catalogue/catalogue.ts`                                             | Every question, joined with its place; `poolOf` draws from it for games, practice and the score review                                                     |
| `places.json`, `src/catalogue/places.ts`                                                   | What questions ask about, kept once: name, article, point, area, flag, feature                                                                             |
| `src/catalogue/catalogue-entry.ts`                                                         | A question as `catalogue.json` holds it, and `joinQuestion` with its place                                                                                 |
| `outlines.json`                                                                            | Areas' geometry, by `OutlineId`                                                                                                                            |
| `src/questions.ts`                                                                         | The question model as the game sees it: `QuestionType`, clue and answer unions, prompts                                                                    |
| `src/ids.ts`, `src/units.ts`                                                               | Branded ids and strings (`QuestionId`, `WikiTitle`…), unit flavours (`Km`, `Ms`…)                                                                          |
| `src/protocol/*.ts`                                                                        | Ticket and `PROTOCOL_VERSION`, `GameConfig`, client message schemas, `GameView` and its parts, server message transforms                                   |
| `src/protocol/view-schema.ts`                                                              | A zod schema of `GameView` for the tests (the client casts)                                                                                                |
| `src/game/game.ts`                                                                         | The `Game` state machine: who is in the room, the phases and clock, commands, and each player's view                                                       |
| `src/game/question-views.ts`, `src/game/player-view.ts`                                    | What players are sent of a question, its reveal and the rounds played; a player's whole view                                                               |
| `src/scoring/round-scoring.ts`                                                             | `scoreRound`: one player's round scored, with its parts and the facts the awards read                                                                      |
| `src/game/round-picking.ts`                                                                | `pickRounds`: a game's questions from the catalogue, by mix, map detail and seed                                                                           |
| `src/paint/paint.ts`, `src/paint/paint-wire.ts`                                            | The H3 paint layer, and its binary encoding                                                                                                                |
| `src/scoring/average-miss.ts`, `strength.ts`, `regions.ts`                                 | The scoring rule, for points and for places painted whole (docs/scoring.md)                                                                                |
| `src/hints.ts`, `src/awards/awards.ts`, `src/scoring/explain.ts`                           | Hint bands, end-of-game awards, a score in words                                                                                                           |
| `src/catalogue/facts.ts`, `src/catalogue/photos.ts`                                        | Reveal facts and photos, by place                                                                                                                          |
| `src/scoring/score-review.ts`, `review-painting.ts`, `score-verdict.ts`, `scoring-case.ts` | The playtesters' score review, and copied scoring cases                                                                                                    |
| `scripts/`                                                                                 | Data builds: `build-regions.ts`, `build-features.ts` and `build-parts.ts` write their types into the catalogue, places and outlines (`write-catalogue.ts`) |

## Server (`packages/server`)

| Module                        | What it holds                                                                                                                                                        |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/rooms.ts`                | `GameRoom`: one Rivalis room per `Game`; binds each `ClientMessageSchemas` topic to a handler; `game-auth.ts` turns tickets into rooms, `inbound.ts` parses messages |
| `src/app.ts`, `src/config.ts` | Fastify, static client, environment settings (`ROUND_MS`…)                                                                                                           |

## Client (`packages/client`)

| Module                                                           | What it holds                                                                                                            |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `src/game-service/`                                              | `GameService`, what screens use; `OnlineGameService`: the WebSocket, views as signals, commands                          |
| `src/net/heartbeat.ts`                                           | Pings the server so a connection that died without closing is noticed and replaced                                       |
| `src/net/server-clock.ts`                                        | The server's clock as this device reads it, for the countdown and the lock at zero, whatever the device's own clock does |
| `src/net/wall-clock-watch.ts`                                    | Notices the device's clock being set, for the log                                                                        |
| `src/screens/`                                                   | One component per screen: Home, Lobby, InGame, Reveal, Results, Solo (practice), ScoreReview                             |
| `src/ui/`                                                        | Shared components; each with a `*TestIds.ts` the browser page objects use                                                |
| `src/round/round.ts`, `src/vr/view/vr-round.ts`                  | Pure round logic for the page and for VR, tested apart from the components                                               |
| `src/round/reveal.ts`                                            | A game's reveal: whose paint shows, the order of the scores list, the answer to show                                     |
| `src/round/round-model.ts`                                       | What a game's round and reveal tell you, as data the page and the headset each render                                    |
| `src/vr/view/game-vr-view.ts`, `src/vr/view/practice-vr-view.ts` | A game's and practice's screens as the headset shows them                                                                |
| `src/round/practice-run.ts`                                      | Practice's run: shuffled pool, scoring each round, reveal and next                                                       |
| `src/data/outlines.ts`, `src/data/borders.ts`                    | Lazily loaded outlines and borders; components reach them through `useOutlines`/`useBorders`                             |
| `src/map/map-prefetch.ts`, `src/data/game-data.ts`               | What the lobby fetches ahead of round 1: the map's first downloads, then the game's data                                 |
| `src/sound/sound.ts`, `round-cue.ts`, `lobby-cue.ts`             | The sound engine and recordings; which cue a change of game view or of the lobby calls for                               |
| `src/paint/paint-commands.ts`                                    | Clear, Trim and Trim to hint, shared by the page's paint tools and the VR wrist menu                                     |
| `src/keyboard/shortcuts.ts`                                      | Every keyboard shortcut: the help card lists it, the handlers match keys against it                                      |
| `src/map/shown-detail.ts`                                        | What each map detail level shows, for the page map and the VR globe                                                      |
| `src/question-types.ts`                                          | Each question type's label, units and colour                                                                             |
| `src/settings/settings.ts`, `src/settings/host-setup.ts`         | Browser-stored settings, and the host's saved setup                                                                      |
| `src/map/map.ts`, `src/paint/paint-*.ts`                         | The MapLibre map and painting on it                                                                                      |
| `src/vr/`                                                        | The headset scene (three.js, IWSDK)                                                                                      |
| `browser/pages/`, `browser/tests/`                               | Playwright page objects, and the end-to-end tests that use them                                                          |

## Checklists

**Add a question type**

1. Add it to `QuestionType` and give it a variant in `questions.ts` (interface, `Question` union), its stored form in `catalogue-entry.ts` (`CatalogueEntry`, `CatalogueEntrySchema`, a case in `joinQuestion`).
2. Build or write its questions into `catalogue.json` and their places into `places.json` (a build script uses `writeQuestions`; a place painted whole needs its area and outline).
3. Give it a look in `client/src/question-types.ts`; the mix editor, practice picker and results read it from there.
4. Check the per-type rules: `EXTRA_TYPES` and `evenMix` in `protocol/config.ts`, `WITH_REVEAL_PHOTO` in `photos.ts`, the score review's mix in `score-review.ts`, `areaNoun` and the Fill tool in `client/src/round/round.ts`.
5. Bump `PROTOCOL_VERSION`: a game's mix gains a key.

**Add a client→server message or a view field**

1. A message: its schema in `ClientMessageSchemas`, a handler in `GameRoom.handlers()` (the compiler insists), a `Game` method, a `GameService` method and its `OnlineGameService` implementation.
2. A view field: the type in the `*GameView` variant(s) of the phases that carry it in `protocol/views.ts`, and the same field in the matching variant schema in `protocol/view-schema.ts`; `view-schema.test.ts` fails until they match.
3. Bump `PROTOCOL_VERSION`.
4. A browser page object, if the e2e tests should drive or read it.

**Add a game setting**

1. A field in `GameConfig`, `DEFAULT_CONFIG` in `game.ts`, `ConfigureSchema` (all in `protocol/config.ts` but `DEFAULT_CONFIG`), and `protocol/view-schema.ts`.
2. The lobby's control and summary (`screens/Lobby.tsx`). The host's saved setup (`host-setup.ts`) takes its fields from `ConfigureSchema`; an old stored form needs mapping there.
3. Bump `PROTOCOL_VERSION`.

`Game.configure()` compares whole configs, and a test of it lists every setting by type, so a new one fails to compile there until it's covered.

**Add a browser setting**

1. `persisted(key, schema, initial)` in `settings.ts` for a string-encoded value, `persistedJson` for JSON.
2. An enum value: wrap the schema in `oldEnumValue` if older builds stored it in another form; any other change of format needs its own migration on read.
</content>

</invoke>
