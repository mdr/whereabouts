// Practice mode against the Vite dev server: take a hint, open and close the
// shortcuts card, paint two blobs,
// undo and redo the second with the keyboard, press toolbar buttons by number, pan with Space and press a
// button with it, trim to the hint and undo it (which the page reports),
// paint on the globe but not the space around it, submit, and see a score.
// Saves screenshots.
import { test } from "../coverage/coverage-test.ts"
import { Tool } from "../../src/paint/tool.ts"
import { HintAxis } from "@whereabouts/shared/hints"
import { ANALYTICS_CODES, WEB_LOG_CODES } from "@whereabouts/shared/telemetry/web-codes"
import { TrimKind } from "../../src/paint/paint-model.ts"
import { newOfflineTab } from "./iwft-tab.ts"
import { shot } from "./support.ts"

test("solo", async ({ browser }) => {
  const tab = await newOfflineTab(browser, "solo", { context: { viewport: { width: 1400, height: 900 } }, dev: true })

  const practiceRoundPage = await test.step("a practice round gives a hint", async () => {
    const practiceRoundPage = await tab.openPractice()
    await practiceRoundPage.screenshot(shot(`1-start.png`))
    await practiceRoundPage.paintTools.expectTrim(true)
    await practiceRoundPage.devDrawer.expectShown()
    await practiceRoundPage.expectUnlimitedHints()
    await practiceRoundPage.useHint(HintAxis.LONGITUDE)
    await practiceRoundPage.expectHintBand(HintAxis.LONGITUDE)
    // Two shapes when the band crosses 180°.
    await practiceRoundPage.map.expectHintShapes({ atLeast: 1, atMost: 2 })
    return practiceRoundPage
  })

  await test.step("the shortcuts card opens and closes", async () => {
    const { shortcuts } = practiceRoundPage
    await shortcuts.pressQuestionMark()
    await shortcuts.expectOpen()
    await shortcuts.pressQuestionMark()
    await shortcuts.expectClosed()
    await shortcuts.pressQuestionMark()
    await shortcuts.pressEscape()
    await shortcuts.expectClosed()
    await shortcuts.clickToolbarButton()
    await shortcuts.expectOpen()
    await shortcuts.clickInsideCard()
    await shortcuts.expectOpen()
    await shortcuts.clickOutsideCard()
    await shortcuts.expectClosed()
  })

  await test.step("zoomed right in, paint is as fine as the brush, whatever the question", async () => {
    const zoom = await practiceRoundPage.map.zoomTo(14)
    await practiceRoundPage.map.dab({ across: 0.5, down: 0.45 })
    // Finer than any question's scoring grid.
    await practiceRoundPage.map.expectPaintFinerThan(8)
    await practiceRoundPage.paintTools.undoWithKeyboard()
    await practiceRoundPage.map.expectYourPaintCells({ exactly: 0 })
    await practiceRoundPage.map.expectScale("300 m")
    await practiceRoundPage.map.zoomTo(zoom)
    await practiceRoundPage.map.expectScale("2000 km")
  })

  const back = await test.step("paint two blobs, undo and redo the second", async () => {
    await practiceRoundPage.map.drag({ across: 0.5, down: 0.45 }, { distance: 120, steps: 20 })
    await practiceRoundPage.map.dab({ across: 0.7, down: 0.54 })
    await practiceRoundPage.map.expectYourPaintCells({ greaterThan: 0 })
    const twoBlobs = await practiceRoundPage.map.yourPaintCells()
    await practiceRoundPage.screenshot(shot(`2-painted.png`))

    await practiceRoundPage.paintTools.undoWithKeyboard()
    await practiceRoundPage.map.expectYourPaintCells({ lessThan: twoBlobs })
    await practiceRoundPage.paintTools.redoWithKeyboard()
    await practiceRoundPage.map.expectYourPaintCells({ exactly: twoBlobs })
    return twoBlobs
  })

  await test.step("number keys press the toolbar's buttons in order", async () => {
    const { paintTools, map } = practiceRoundPage
    await paintTools.pressNumber(1)
    await paintTools.expectSelectedTool(Tool.PAN)
    await paintTools.pressNumber(3)
    await paintTools.expectSelectedTool(Tool.ERASE)
    await paintTools.pressNumber(2)
    await paintTools.expectSelectedTool(Tool.PAINT)
    await practiceRoundPage.shortcuts.pressQuestionMark()
    await practiceRoundPage.shortcuts.expectOpen()
    await paintTools.pressNumber(4)
    await practiceRoundPage.shortcuts.pressEscape()
    await practiceRoundPage.shortcuts.expectClosed()
    await map.expectYourPaintCells({ exactly: back })
    await paintTools.pressNumber(4)
    await map.expectYourPaintCells({ exactly: 0 })
    await paintTools.undoWithKeyboard()
    await map.expectYourPaintCells({ exactly: back })
  })

  await test.step("Space and Enter on a Tabbed-to button", async () => {
    // Space presses a button the player Tabbed to, but pans with a clicked
    // tool button focused.
    await practiceRoundPage.paintTools.selectTool(Tool.PAN)
    await practiceRoundPage.paintTools.tabOnAndPress("Space")
    await practiceRoundPage.paintTools.expectSelectedTool(Tool.PAINT)
    await practiceRoundPage.paintTools.selectTool(Tool.PAINT)
    await practiceRoundPage.map.dragHoldingSpace({ across: 0.3, down: 0.6 })
    // A drag holding Space paints nothing.
    await practiceRoundPage.map.expectYourPaintCells({ exactly: back })
    // Enter submits the round, but not while the player has Tabbed to a button.
    await practiceRoundPage.paintTools.selectTool(Tool.PAN)
    await practiceRoundPage.paintTools.tabOnAndPress("Enter")
    await practiceRoundPage.paintTools.expectSelectedTool(Tool.PAINT)
    await practiceRoundPage.expectNotSubmitted()
  })

  // Trim to hint drops whatever paint is outside the band; undo brings it back.
  await test.step("trim to hint, then undo", async () => {
    // Measured as paint, not cells: the trim splits a cell across the band's edge into finer ones.
    const before = await practiceRoundPage.map.yourPaintMass()
    await practiceRoundPage.paintTools.trimToHint()
    await practiceRoundPage.map.expectYourPaintMass({ atMost: before })
    await practiceRoundPage.screenshot(shot(`2b-trimmed-to-hint.png`))
    await practiceRoundPage.paintTools.undoWithKeyboard()
    await practiceRoundPage.map.expectYourPaintMass({ exactly: before })
  })

  await test.step("the page sends what happened and what the player did", async () => {
    await tab.expectTelemetry(WEB_LOG_CODES.app.started)
    await tab.expectTelemetry(ANALYTICS_CODES.nav.screenOpened)
    await tab.expectTelemetry(ANALYTICS_CODES.paint.trimmed, { trim: TrimKind.HINT })
    await tab.expectTelemetry(ANALYTICS_CODES.paint.undone)
  })

  await test.step("paint on the globe but not the space around it", async () => {
    await practiceRoundPage.map.toggleGlobe()
    await practiceRoundPage.map.expectGlobe(true)
    await practiceRoundPage.map.dab({ across: 0.98, down: 0.5 })
    // A dab beside the globe paints nothing.
    await practiceRoundPage.map.expectYourPaintCells({ exactly: back })
    await practiceRoundPage.map.dab({ across: 0.4, down: 0.5 })
    await practiceRoundPage.map.expectYourPaintCells({ greaterThan: back })
    await practiceRoundPage.screenshot(shot(`2c-globe.png`))
    await practiceRoundPage.map.toggleGlobe()
    await practiceRoundPage.map.expectGlobe(false)
    console.log("blobs:", await practiceRoundPage.devDrawer.blobs())
    await practiceRoundPage.devDrawer.hide()
    await practiceRoundPage.devDrawer.expectAbsent()
  })

  // The globe button, just clicked, has focus; Enter still submits.
  await test.step("submit and see a score", async () => {
    const practiceRevealPage = await practiceRoundPage.submitWithKeyboard()
    await practiceRevealPage.expectScoreIsInteger()
    await practiceRevealPage.expectFactLine()
    await practiceRevealPage.expectPhoto()
    await practiceRevealPage.map.hover({ across: 0.55, down: 0.4 })
    await practiceRevealPage.screenshot(shot(`3-reveal.png`))
  })
})
