import { compactRecord, finestResolution } from "@whereabouts/shared/paint/compact"
import { PaintLayer } from "@whereabouts/shared/paint/paint"
import type { Question } from "@whereabouts/shared/questions"
import { scoreAnswer, type ScoredAnswer } from "@whereabouts/shared/scoring/regions"
import { caseQuestion } from "@whereabouts/shared/scoring/score-review"
import { buildDistribution } from "@whereabouts/shared/scoring/scoring"
import { ScoringRule, type ScoringCase } from "@whereabouts/shared/scoring/scoring-case"
import type { usePaint } from "../../ui/map/MapView/MapView"

/** The paint on the map now and its score, compacted as a game would score it, as a scoring case. */
export const paintCase = (
  paint: ReturnType<typeof usePaint>,
  question: Question,
  answer: ScoredAnswer
): ScoringCase => {
  const floor = paint.floor.value
  const cells = compactRecord(paint.layer.toRecord())
  return {
    question: caseQuestion(question, answer),
    kernel: ScoringRule.AVERAGE_MISS,
    floor,
    resolution: finestResolution(cells),
    ...scoreAnswer(buildDistribution(PaintLayer.fromRecord(cells).toCells(), floor), answer),
    cells
  }
}
