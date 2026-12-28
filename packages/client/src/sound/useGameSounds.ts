import { useEffect, useRef } from "preact/hooks"
import type { PlayerId } from "@whereabouts/shared/ids"
import type { ResultsGameView, RevealView, RoundView } from "@whereabouts/shared/protocol/views"
import type { GameService } from "../game-service/game-service"
import { Chime, sound } from "./sound"
import { lobbyCue } from "./lobby-cue"
import { RoundCue, roundCue, type RoundState } from "./round-cue"
import { Phase } from "@whereabouts/shared/protocol/views"

interface Seat {
  id: PlayerId
}

/** What the sounds follow in a game view. */
export type SoundView =
  | { phase: Phase.LOBBY; you: Seat; players: Seat[]; spectators: Seat[] }
  | Pick<ResultsGameView, "phase">
  | { phase: Phase.GUESSING; round: Pick<RoundView, "index" | "deadline"> }
  | { phase: Phase.REVEAL; reveal: Pick<RevealView, "index"> }

/**
 * The online game's sounds, driven by changes of view: a note for each
 * person joining or leaving the lobby, the rising cue when a
 * round starts, the countdown timed to each round's deadline, and the
 * falling cue (instead of the alarm) when everyone finishes early, and
 * applause at the final results. The spray and eraser are the map's
 * business (MapView), and Pass and Clear play their own, where they happen.
 */
export const useGameSounds = (game: Pick<GameService, "timeUntil">, view: SoundView | undefined): void => {
  const previous = useRef<RoundState | undefined>(undefined)
  const lastDeadline = useRef<number | undefined>(undefined)
  const lastSeated = useRef<PlayerId[] | undefined>(undefined)
  const phase = view?.phase
  const round =
    view?.phase === Phase.GUESSING ? view.round.index : view?.phase === Phase.REVEAL ? view.reveal.index : undefined
  const deadline = view?.phase === Phase.GUESSING ? view.round.deadline : undefined

  useEffect(() => {
    if (view?.phase !== Phase.LOBBY) {
      lastSeated.current = undefined
      return
    }
    const seated = [...view.players, ...view.spectators].map((seat) => seat.id)
    const { joined, left } = lobbyCue(lastSeated.current, seated, view.you.id)
    if (left) sound.leave()
    for (const others of joined) sound.join(others)
    lastSeated.current = seated
  }, [view])

  useEffect(() => {
    if (phase === undefined) return
    const next = { phase, round }
    const timeLeft = lastDeadline.current === undefined ? 0 : game.timeUntil(lastDeadline.current)
    const cue = roundCue(previous.current, next, timeLeft)
    if (cue === RoundCue.ROUND_START) sound.chime(Chime.RISING)
    if (cue === RoundCue.FINISHED_EARLY) {
      sound.stopCountdown()
      sound.chime(Chime.FALLING)
    }
    if (cue === RoundCue.RESULTS) {
      sound.stopCountdown()
      sound.play("applause")
    }
    previous.current = next
  }, [phase, round, game])

  // Each round's countdown, including one joined partway through (after a
  // refresh, say). Nothing cancels it when the round ends on time, so the
  // alarm plays out; finishing early stops it above.
  useEffect(() => {
    if (deadline === undefined) return
    lastDeadline.current = deadline
    sound.scheduleCountdown(game.timeUntil(deadline))
  }, [deadline, game])

  useEffect(() => () => sound.stopAll(), [])
}
