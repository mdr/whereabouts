// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vite-plus/test"
import { renderHook, type RenderHookResult } from "@testing-library/preact"
import { playerId, type PlayerId } from "@whereabouts/shared/ids"
import { Phase } from "@whereabouts/shared/protocol/views"
import type { Instant, Ms } from "@whereabouts/shared/units"
import { Chime } from "./sound"
import { useGameSounds, type SoundView } from "./useGameSounds"

const sound = vi.hoisted(() => ({
  chime: vi.fn(),
  join: vi.fn(),
  leave: vi.fn(),
  play: vi.fn(),
  scheduleCountdown: vi.fn(),
  stopCountdown: vi.fn(),
  stopAll: vi.fn()
}))

vi.mock("./sound", async (original) => ({ ...(await original<object>()), sound }))

type View = SoundView

const DEADLINE: Instant = 60_000
const seat = (id: string): { id: PlayerId } => ({ id: playerId(id) })
const [YOU, BOB, CARA, DEV, SAM] = ["p1", "p2", "p3", "p4", "p5"] as const
const lobby = (players: string[] = [YOU], spectators: string[] = []): View => ({
  phase: Phase.LOBBY,
  you: seat(YOU),
  players: players.map(seat),
  spectators: spectators.map(seat)
})
const guessing = (index = 0): View => ({ phase: Phase.GUESSING, round: { index, deadline: DEADLINE } })
const reveal = (index = 0): View => ({ phase: Phase.REVEAL, reveal: { index } })
const results: View = { phase: Phase.RESULTS }

interface Setup {
  hook: RenderHookResult<void, View>
  at: (time: Instant, view: View) => void
}

const setup = (first: View): Setup => {
  let now: Instant = 0
  const conn = { timeUntil: (at: Instant): Ms => at - now }
  const hook = renderHook((view: View) => useGameSounds(conn, view), { initialProps: first })
  const at = (time: Instant, view: View): void => {
    now = time
    hook.rerender(view)
  }
  return { hook, at }
}

beforeEach(() => vi.clearAllMocks())

describe("useGameSounds", () => {
  it("cues nothing for the view a refresh lands on, but times its countdown", () => {
    setup(guessing())
    expect(sound.chime).not.toHaveBeenCalled()
    expect(sound.scheduleCountdown).toHaveBeenCalledWith(DEADLINE)
  })

  it("chimes up as a round starts", () => {
    const { at } = setup(lobby())
    at(0, guessing())
    expect(sound.chime).toHaveBeenCalledWith(Chime.RISING)
  })

  it("stops the countdown and chimes down when everyone finishes early", () => {
    const { at } = setup(lobby())
    at(0, guessing())
    at(30_000, reveal())
    expect(sound.stopCountdown).toHaveBeenCalledTimes(1)
    expect(sound.chime).toHaveBeenLastCalledWith(Chime.FALLING)
  })

  it("lets the alarm play when the round runs out of time", () => {
    const { at } = setup(lobby())
    at(0, guessing())
    at(DEADLINE, reveal())
    expect(sound.stopCountdown).not.toHaveBeenCalled()
    expect(sound.chime).not.toHaveBeenCalledWith(Chime.FALLING)
  })

  it("stops the countdown and applauds at the final results", () => {
    const { at } = setup(guessing())
    at(30_000, results)
    expect(sound.stopCountdown).toHaveBeenCalled()
    expect(sound.play).toHaveBeenCalledWith("applause")
  })

  it("plays a note for each person joining the lobby, player or watcher", () => {
    const { at } = setup(lobby())
    at(0, lobby([YOU, BOB]))
    at(0, lobby([YOU, BOB], [SAM]))
    expect(sound.join.mock.calls).toEqual([[0], [1]])
    expect(sound.leave).not.toHaveBeenCalled()
  })

  it("plays the leaving note when someone goes from the lobby", () => {
    const { at } = setup(lobby([YOU, BOB]))
    at(0, lobby())
    expect(sound.leave).toHaveBeenCalledTimes(1)
  })

  it("stays quiet when a player steps back to watch", () => {
    const { at } = setup(lobby([YOU, BOB]))
    at(0, lobby([YOU], [BOB]))
    expect(sound.join).not.toHaveBeenCalled()
    expect(sound.leave).not.toHaveBeenCalled()
  })

  it("stays quiet about who came and went during a game, once back in the lobby", () => {
    const { at } = setup(lobby([YOU, BOB]))
    at(0, guessing())
    at(30_000, results)
    at(40_000, lobby([YOU, CARA, DEV]))
    expect(sound.join).not.toHaveBeenCalled()
    expect(sound.leave).not.toHaveBeenCalled()
  })

  it("silences everything when the game screen goes", () => {
    setup(guessing()).hook.unmount()
    expect(sound.stopAll).toHaveBeenCalled()
  })
})
