/** Scoring one player's round: the score, its parts, and the facts the awards read. */
import { FactsType, type RoundFacts } from "../awards/player-facts.ts"
import { explainPoint, isHedge } from "./explain.ts"
import { PaintLayer, paintResolution } from "../paint/paint.ts"
import { RoundGuessType, type PaintSubmission, type RoundGuess, type SpeedBonus } from "../protocol/views.ts"
import { AnswerType } from "../questions.ts"
import { regionMisfit, scoreAnswer, type ScoredAnswer } from "./regions.ts"
import { buildDistribution, type Kernel } from "./scoring.ts"
import { speedFactor } from "./speed.ts"
import type { Instant, Ms, Points } from "../units.ts"

export enum SubmissionType {
  DRAFT = "DRAFT",
  LOCKED = "LOCKED"
}

interface DraftSubmission {
  type: SubmissionType.DRAFT
  paint: PaintSubmission
}

interface LockedSubmission {
  type: SubmissionType.LOCKED
  paint: PaintSubmission
  /** When the player locked in. */
  at: Instant
  /** Scored on locking in, so the round's end need not score everyone at once. */
  scored: ScoredRound
}

/** A player's guess on a round. */
export type Submission = DraftSubmission | LockedSubmission

export interface ScoredRound {
  /** With the speed bonus, if any. */
  score: Points
  guess: RoundGuess
  facts: RoundFacts
  speed?: SpeedBonus
}

export interface RoundTiming {
  startedAt: Instant
  roundLength: Ms | undefined
  speedBonus: boolean
}

/**
 * Score `paint` against `answer`, locked in at `lockedAt` or still a draft.
 * No paint, or an empty one, is a pass; so is a blank map at the deadline,
 * so waiting out the clock never beats pressing Pass. Only a painted guess
 * locked in before a deadline earns the speed bonus, so passing at once
 * gains nothing.
 */
export const scoreRound = (
  label: string,
  answer: ScoredAnswer,
  paint: PaintSubmission | undefined,
  lockedAt: Instant | undefined,
  kernel: Kernel,
  { startedAt, roundLength, speedBonus }: RoundTiming
): ScoredRound => {
  const submittedPaint = paint && Object.keys(paint.cells).length > 0 ? paint : undefined
  const resolution = paintResolution(answer)
  const cells = submittedPaint ? [...PaintLayer.fromRecord(resolution, submittedPaint.cells).toCells()] : []
  const painted = submittedPaint ? buildDistribution(cells, submittedPaint.floor) : undefined
  const { score: accuracy, parts } = scoreAnswer(painted, answer, kernel)
  const lockedAfter = lockedAt === undefined ? undefined : lockedAt - startedAt
  const timing = { label, lockedAfter, roundLength }
  if (!submittedPaint || !painted)
    return {
      score: accuracy,
      guess: { type: RoundGuessType.PASSED },
      facts: { type: FactsType.PASSED, ...timing, score: accuracy }
    }
  const speed =
    speedBonus && lockedAfter !== undefined && roundLength !== undefined
      ? { accuracy, factor: speedFactor(lockedAfter, roundLength) }
      : undefined
  const score = speed ? speed.accuracy * speed.factor : accuracy
  const base = { ...timing, score }
  const guess: RoundGuess = { type: RoundGuessType.PAINTED, paint: submittedPaint, resolution, parts }
  const area = cells.reduce((sum, cell) => sum + cell.area, 0)
  if (answer.type === AnswerType.AREA) {
    const misfit = regionMisfit(painted, answer)
    // A country's tolerance is a fifth of its equivalent radius.
    const region = {
      precision: misfit.precision,
      nextDoor: misfit.precision < 0.1 && misfit.off !== undefined && misfit.off.distance < 5 * answer.tolerance
    }
    return { score, guess, ...(speed ? { speed } : {}), facts: { type: FactsType.AREA, ...base, area, region } }
  }
  if (parts.type !== AnswerType.POINT) throw new Error("area parts for a point answer")
  const explanation = explainPoint(painted, answer.at, answer.tolerance, parts.A, parts.B, kernel)
  const best = Math.max(explanation.best, accuracy)
  const point = {
    spot: explanation.spot,
    miss: explanation.miss,
    spread: 1000 - best,
    missCost: best - accuracy,
    hedged: isHedge(explanation, accuracy, answer.tolerance),
    tolerance: answer.tolerance
  }
  return { score, guess, ...(speed ? { speed } : {}), facts: { type: FactsType.POINT, ...base, area, point } }
}
