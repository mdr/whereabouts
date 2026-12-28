import { z } from "zod"
import { PointsSchema } from "../units.ts"

/**
 * What playtesters think their own practice paint should score, as the dev
 * drawer exports it (one JSON object a line). The case is the paint and its
 * score as encodeCase writes them, so it can be re-scored as the scoring changes.
 */
export const ScoreTargetSchema = z.object({
  label: z.string(),
  /** What it scored when saved. */
  score: PointsSchema,
  shouldBe: PointsSchema,
  note: z.string().optional(),
  case: z.string(),
  /** When, as an ISO date. */
  at: z.string()
})
