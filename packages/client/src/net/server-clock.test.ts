import { afterEach, describe, expect, it, vi } from "vite-plus/test"
import { FORGET_AFTER, ServerClock } from "./server-clock"

/** A clock read against a monotonic clock that the test moves. */
const makeClock = (): { clock: ServerClock; at: (now: number) => void } => {
  let now = 0
  return { clock: new ServerClock(() => now), at: (next) => (now = next) }
}

describe("ServerClock", () => {
  afterEach(() => void vi.useRealTimers())

  it.each([3440, -3000])("is not moved by the device's clock being set by %i ms", (step) => {
    vi.useFakeTimers({ now: 1_000_000 })
    const clock = new ServerClock()
    clock.heard(1_003_450)
    vi.setSystemTime(Date.now() + step)
    vi.advanceTimersByTime(1000)
    expect(clock.timeUntil(1_014_450)).toBe(10_000)
    clock.heard(1_004_450)
    expect(clock.timeUntil(1_014_450)).toBe(10_000)
  })

  it("goes by the least delayed message, and says how late another came", () => {
    const { clock, at } = makeClock()
    expect(clock.heard(50_000)).toBe(0)
    at(10_000)
    expect(clock.heard(59_200)).toBe(800)
    expect(clock.timeUntil(70_000)).toBe(10_000)
  })

  it("catches up at the next message after a sleep that stopped the monotonic clock", () => {
    const { clock, at } = makeClock()
    clock.heard(50_000)
    // 21 s on the server's clock, of which this device slept 20.
    at(1000)
    clock.heard(71_000)
    expect(clock.timeUntil(81_000)).toBe(10_000)
  })

  it("forgets an old reading, so it follows a server clock set back", () => {
    const { clock, at } = makeClock()
    clock.heard(50_000)
    at(60_000)
    clock.heard(108_000)
    expect(clock.timeUntil(118_000)).toBe(8000)
    at(FORGET_AFTER)
    clock.heard(168_000)
    expect(clock.timeUntil(178_000)).toBe(10_000)
  })

  it("starts again on reset", () => {
    const { clock, at } = makeClock()
    clock.heard(50_000)
    clock.reset()
    at(1000)
    clock.heard(50_500)
    expect(clock.timeUntil(60_500)).toBe(10_000)
  })

  it("goes by the device's own clock before any message", () => {
    vi.useFakeTimers({ now: 1_000_000 })
    expect(new ServerClock().timeUntil(1_010_000)).toBe(10_000)
  })
})
