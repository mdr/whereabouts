// Practice's dev drawer marks the answer and collects what the paint should score: saved twice in
// one round while painting, one removed, the other kept over a reload and exported.
import { expect } from "@playwright/test"
import { ScoreTargetSchema } from "@whereabouts/shared/scoring/score-target"
import { decodeCase } from "@whereabouts/shared/scoring/scoring-case"
import { test } from "../coverage/coverage-test.ts"
import { PracticeRoundPage } from "../pages/PracticeRoundPage.ts"
import { newOfflineTab } from "./iwft-tab.ts"
import { shot } from "./support.ts"

test("score-targets", async ({ browser }) => {
  const tab = await newOfflineTab(browser, "targets", {
    context: { viewport: { width: 1400, height: 1100 } },
    dev: true
  })
  const first = await tab.openPractice()

  const round = await test.step("the answer is marked while painting, in each round", async () => {
    await first.map.expectAnswerMarked()
    await first.map.dab({ across: 0.5, down: 0.45 })
    const reveal = await first.submit()
    await reveal.next()
    const second = await PracticeRoundPage.whenShown(tab)
    await second.map.expectAnswerMarked()
    return second
  })

  const cells = await test.step("save what two paintings should score, still painting", async () => {
    await round.map.dab({ across: 0.5, down: 0.45 })
    await round.map.expectYourPaintCells({ greaterThan: 0 })
    const cells = await round.map.yourPaintCells()
    await round.devDrawer.saveScoreTarget(640, "Right country")
    await round.devDrawer.expectScoreTargets(1)
    await round.map.dab({ across: 0.6, down: 0.55 })
    await round.map.expectYourPaintCells({ greaterThan: cells })
    await round.devDrawer.saveScoreTarget(200, "")
    await round.devDrawer.expectScoreTargets(2)
    await round.devDrawer.expectNewestTargetScoredAsLive()
    await round.screenshot(shot("score-targets.png"))
    return cells
  })

  await test.step("remove the second, and the first outlives a reload", async () => {
    await round.devDrawer.removeNewestScoreTarget()
    await round.devDrawer.expectScoreTargets(1)
    await round.reload()
    await round.devDrawer.expectScoreTargets(1)
  })

  await test.step("the export holds the score and the paint", async () => {
    const lines = (await round.devDrawer.exportScoreTargets()).trim().split("\n")
    expect(lines, "one line for the one kept").toHaveLength(1)
    const target = ScoreTargetSchema.parse(JSON.parse(lines[0]!))
    expect(target, "what it should score, and why").toMatchObject({ shouldBe: 640, note: "Right country" })
    const scoringCase = await decodeCase(target.case)
    expect(Object.keys(scoringCase.cells), "the paint as it was when saved").toHaveLength(cells)
    expect(scoringCase.score, "and what it scored").toBeCloseTo(target.score, 0)
  })
})
