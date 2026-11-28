import { describe, expect, it } from "vite-plus/test"
import { MOST_SPEED_FACTOR, SPEED_GRACE, speedFactor } from "./speed.ts"

describe("speedFactor", () => {
  it("is the most through the grace, then falls evenly to 1 at the deadline", () => {
    expect(speedFactor(0, 60_000)).toBe(MOST_SPEED_FACTOR)
    expect(speedFactor(SPEED_GRACE, 60_000)).toBe(MOST_SPEED_FACTOR)
    expect(speedFactor((SPEED_GRACE + 60_000) / 2, 60_000)).toBe(1.25)
    expect(speedFactor(60_000, 60_000)).toBe(1)
  })

  it("never goes below 1, for a lock-in in the grace after the deadline", () => {
    expect(speedFactor(61_000, 60_000)).toBe(1)
  })

  it("is in hundredths, so the reveal's sum adds up", () => {
    const factor = speedFactor(17_777, 30_000)
    expect(factor * 100).toBe(Math.round(factor * 100))
  })
})
