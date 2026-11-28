// With the speed bonus on, the Done button shows what locking in now would earn,
// and the reveal splits Alice's score into accuracy and speed, on her card and her row. Bob is seated
// by the server and leaves his round to the clock.
import { ROUND_GRACE } from "@whereabouts/shared/game/game"
import { evenMix } from "@whereabouts/shared/protocol/config"
import { test } from "../game-server/game-server.ts"
import { newTab } from "./iwft-tab.ts"
import { shot } from "./support.ts"

const ROUND_LENGTH = 60_000

test.use({ serverOptions: { config: { mix: evenMix(1), roundLength: ROUND_LENGTH } } })

test("speed bonus", async ({ browser, game }) => {
  const aliceHomePage = await (await newTab(browser, "Alice", { game })).openHome()
  await aliceHomePage.enterName("Alice")
  const aliceLobbyPage = await aliceHomePage.hostGame()
  game.seat(["Bob"])
  await aliceLobbyPage.players.waitForPlayer("Bob")
  await aliceLobbyPage.chooseSpeedBonus(true)
  const aliceRoundPage = await aliceLobbyPage.startGame()

  await aliceRoundPage.map.untilUploaded(() => aliceRoundPage.map.drag({ across: 0.5, down: 0.4 }))
  await aliceRoundPage.hud.expectSpeedBonus()
  await aliceRoundPage.screenshot(shot("speed-bonus-round.png"))
  await aliceRoundPage.finish()
  game.advance(ROUND_LENGTH + ROUND_GRACE)
  const aliceRevealPage = await aliceRoundPage.waitForReveal()
  await aliceRevealPage.expectSpeedBonus()
  await aliceRevealPage.expectSpeedBreakdown("Alice", true)
  await aliceRevealPage.expectSpeedBreakdown("Bob", false)
  await aliceRevealPage.screenshot(shot("speed-bonus-reveal.png"))
})
