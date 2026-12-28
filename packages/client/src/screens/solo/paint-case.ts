import type { Question } from "@whereabouts/shared/questions"
import { AnswerType } from "@whereabouts/shared/questions"
import { scoreAnswer, type ScoredAnswer } from "@whereabouts/shared/scoring/regions"
import { caseQuestion } from "@whereabouts/shared/scoring/score-review"
import { buildDistribution, type ChoosableKernel } from "@whereabouts/shared/scoring/scoring"
import { RegionKernel, type ScoringCase } from "@whereabouts/shared/scoring/scoring-case"
import type { usePaint } from "../../ui/map/MapView/MapView"

/** The paint on the map now and its score, as a scoring case. */
export const paintCase = (
  paint: ReturnType<typeof usePaint>,
  question: Question,
  answer: ScoredAnswer,
  kernel: ChoosableKernel
): ScoringCase => {
  const floor = paint.floor.value
  return {
    question: caseQuestion(question, answer),
    kernel: answer.type === AnswerType.AREA ? RegionKernel.REGION : kernel.id,
    floor,
    resolution: paint.layer.resolution,
    ...scoreAnswer(buildDistribution(paint.layer.toCells(), floor), answer, kernel),
    cells: paint.layer.toRecord()
  }
}
