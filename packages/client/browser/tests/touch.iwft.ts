// Touch on the map in practice mode, against the Vite dev server: one finger
// paints; two fingers pan and zoom and leave no paint behind; a palm landing
// on a stroke, or a thumb on the toolbar, changes nothing.
import { test } from "../coverage/coverage-test.ts"
import { newOfflineTab } from "./iwft-tab.ts"
import { shot } from "./support.ts"

test("touch", async ({ browser }) => {
  const tab = await newOfflineTab(browser, "touch", {
    context: { viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true }
  })

  const practiceRoundPage = await tab.openPractice()
  // Else a stroke also pans a pinch-zoomed page.
  await practiceRoundPage.map.expectTouchAction("none")
  await practiceRoundPage.map.fingerDrag({ across: 0.49, down: 0.52 })
  await practiceRoundPage.map.expectYourPaintCells({ greaterThan: 0 })
  await practiceRoundPage.screenshot(shot(`touch-1-painted.png`))

  await practiceRoundPage.paintTools.clear()
  await practiceRoundPage.map.expectYourPaintCells({ exactly: 0 })
  await practiceRoundPage.map.pinchOut({ across: 0.49, down: 0.52 })
  // A pinch paints nothing.
  await practiceRoundPage.map.expectYourPaintCells({ exactly: 0 })
  await practiceRoundPage.screenshot(shot(`touch-2-pinched.png`))

  // A palm on a stroke under way: the stroke carries on, and the map stays put.
  const spot = { across: 0.49, down: 0.52 }
  await practiceRoundPage.map.fingerDrag(spot)
  await practiceRoundPage.map.expectYourPaintCells({ greaterThan: 0 })
  const halfStroke = await practiceRoundPage.map.yourPaintCells()
  await practiceRoundPage.paintTools.clear()
  await practiceRoundPage.map.expectYourPaintCells({ exactly: 0 })
  const zoom = await practiceRoundPage.map.zoom()
  await practiceRoundPage.map.fingerDragJoinedByPalm(spot)
  await practiceRoundPage.map.expectYourPaintCells({ greaterThan: halfStroke })
  await practiceRoundPage.map.expectZoomStays(zoom)

  // A thumb resting on the toolbar is no part of a gesture on the map.
  await practiceRoundPage.paintTools.clear()
  await practiceRoundPage.map.expectYourPaintCells({ exactly: 0 })
  await practiceRoundPage.map.fingerDragWithThumbOnToolbar(spot)
  await practiceRoundPage.map.expectYourPaintCells({ greaterThan: 0 })
})
