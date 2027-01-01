import type { Instant, Ms } from "@whereabouts/shared/units"

/**
 * Longer than a round and its reveal, so that some message in it came
 * promptly; short enough that a wrong reading lasts only a round or two.
 */
export const FORGET_AFTER: Ms = 120_000

interface Reading {
  at: Ms
  ahead: Ms
}

/**
 * The server's clock, read against this device's monotonic clock, as the wall
 * clock can be set while a game is on. A message handled late reads low,
 * never high, so the server is taken to be as far ahead as the most any
 * recent message said.
 */
export class ServerClock {
  /** Each is further ahead than every later one, so the first is the most. */
  private readings: Reading[] = []
  private readonly monotonic: () => Ms

  constructor(monotonic: () => Ms = () => performance.now()) {
    this.monotonic = monotonic
  }

  reset(): void {
    this.readings = []
  }

  /** Takes a reading from a message the server stamped `serverTime`; returns how late it came, next to the promptest recent one. */
  heard(serverTime: Instant): Ms {
    const at = this.monotonic()
    const ahead = serverTime - at
    const kept = this.readings.filter((old) => at - old.at < FORGET_AFTER && old.ahead > ahead)
    this.readings = [...kept, { at, ahead }]
    return this.readings[0]!.ahead - ahead
  }

  timeUntil(at: Instant): Ms {
    const best = this.readings[0]
    return at - (best ? this.monotonic() + best.ahead : Date.now())
  }
}
