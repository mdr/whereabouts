import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test"
import { WallClockWatch } from "./wall-clock-watch"

describe("WallClockWatch", () => {
  beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }))
  afterEach(() => void vi.useRealTimers())

  it("reports the wall clock being set, either way, once", () => {
    const watch = new WallClockWatch()
    expect(watch.step()).toBeUndefined()
    vi.setSystemTime(Date.now() + 3440)
    expect(watch.step()).toBe(3440)
    expect(watch.step()).toBeUndefined()
    vi.setSystemTime(Date.now() - 2000)
    expect(watch.step()).toBe(-2000)
  })

  it("says nothing of time passing, or of a small correction", () => {
    const watch = new WallClockWatch()
    watch.step()
    vi.advanceTimersByTime(60_000)
    expect(watch.step()).toBeUndefined()
    vi.setSystemTime(Date.now() + 100)
    expect(watch.step()).toBeUndefined()
  })
})
