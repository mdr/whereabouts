// A lake on the Minimal map, which does not draw it: asked all the same, with
// no trim, as that would show where the lakes are.
import { MapDetail, mixOf } from "@whereabouts/shared/protocol/config"
import { QuestionType } from "@whereabouts/shared/questions"
import { test } from "../game-server/game-server.ts"
import { newTab } from "./iwft-tab.ts"
import { shot } from "./support.ts"

test.use({
  serverOptions: {
    config: { mix: mixOf({ [QuestionType.FEATURE]: 1 }), roundLength: 60_000, mapDetail: MapDetail.MINIMAL },
    questions: (question) => question.id === "lake-lake-turkana"
  }
})

test("a lake on the Minimal map", async ({ browser, game }) => {
  const tab = await newTab(browser, "Alice", { game })
  const homePage = await tab.openHome()
  await homePage.enterName("Alice")
  const roundPage = await (await homePage.hostGame()).startGame()
  await roundPage.paintTools.waitUntilEnabled()
  await roundPage.paintTools.expectTrim(false)
  await roundPage.screenshot(shot("lake-minimal.png"))
})
