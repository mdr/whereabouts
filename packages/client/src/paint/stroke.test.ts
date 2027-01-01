import { describe, expect, it } from "vite-plus/test"
import { PINCH_DRIFT, PINCH_WINDOW, strokePoints, touchStart, TouchStep, type StrokeProgress } from "./stroke"

describe("strokePoints", () => {
  it("stamps where a stroke starts", () => {
    expect(strokePoints(undefined, { x: 5, y: 7 }, 40)).toEqual([{ x: 5, y: 7 }])
  })

  it("stamps a quarter of the brush apart along a drag, never past where it got to", () => {
    expect(strokePoints({ x: 0, y: 0 }, { x: 35, y: 0 }, 40)).toEqual([
      { x: 10, y: 0 },
      { x: 20, y: 0 },
      { x: 30, y: 0 }
    ])
  })

  it("waits for a slow drag to cover a step", () => {
    expect(strokePoints({ x: 0, y: 0 }, { x: 6, y: 8 }, 48)).toEqual([])
  })

  it("keeps a tiny brush's stamps at least 2 px apart", () => {
    expect(strokePoints({ x: 0, y: 0 }, { x: 0, y: 5 }, 4)).toHaveLength(2)
  })
})

describe("touch", () => {
  const stroke = (age: number, reach: number): StrokeProgress => ({ age, reach })

  it("paints with one finger when painting is on", () => {
    expect(touchStart(1, true, undefined)).toBe(TouchStep.BEGIN)
  })

  it("leaves the map a pinch, and one finger when painting is off", () => {
    expect(touchStart(2, true, undefined)).toBe(TouchStep.IGNORE)
    expect(touchStart(3, true, undefined)).toBe(TouchStep.IGNORE)
    expect(touchStart(1, false, undefined)).toBe(TouchStep.IGNORE)
  })

  it("takes back a stroke a second finger joins early, as the start of a pinch", () => {
    expect(touchStart(2, true, stroke(0, 0))).toBe(TouchStep.ABANDON)
    expect(touchStart(2, true, stroke(PINCH_WINDOW - 1, 300))).toBe(TouchStep.ABANDON)
  })

  it("takes back a stroke that has stayed put however long, as a slow pinch", () => {
    expect(touchStart(2, true, stroke(5000, PINCH_DRIFT - 1))).toBe(TouchStep.ABANDON)
  })

  it("carries on with a stroke that was meant when a palm lands, however many touches", () => {
    expect(touchStart(2, true, stroke(PINCH_WINDOW, PINCH_DRIFT))).toBe(TouchStep.CONTINUE)
    expect(touchStart(4, true, stroke(10_000, 800))).toBe(TouchStep.CONTINUE)
  })
})
