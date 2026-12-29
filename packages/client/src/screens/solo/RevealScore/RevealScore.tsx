import type { ReadonlySignal } from "@preact/signals"
import { scorePoint } from "@whereabouts/shared/scoring/average-miss"
import type { Distribution } from "@whereabouts/shared/scoring/scoring"
import type { AnswerParts, ScoredAnswer } from "@whereabouts/shared/scoring/regions"
import { AnswerType } from "@whereabouts/shared/questions"
import { greatCircleDistance, type LatLon } from "@whereabouts/shared/geo"
import { Card } from "../../../ui/Card/Card"
import { formatDistance } from "../../../ui/format"
import { ScoreParts } from "../../../ui/round/ScoreParts"
import styles from "./RevealScore.module.css"

/** The revealed score's parts, and what other answers would have scored. */
export const RevealScore = ({
  answer,
  parts,
  painted,
  hover
}: {
  answer: ScoredAnswer
  parts: AnswerParts
  /** Undefined for a pass. */
  painted: Distribution | undefined
  hover: ReadonlySignal<LatLon | undefined>
}) => {
  const hovered = hover.value
  // "What if the answer were here" only means something for a point answer.
  let hoverText: string | undefined =
    answer.type === AnswerType.AREA ? undefined : "Move the mouse over the map to see the score for other answers."
  if (hovered && answer.type === AnswerType.POINT && painted) {
    const distance = greatCircleDistance(hovered, answer.at)
    hoverText = `If the answer were here: ${Math.round(scorePoint(painted, hovered))} · ${formatDistance(distance)} from the real answer`
  }
  return (
    <Card title="Score">
      <ScoreParts parts={parts} />
      {hoverText && <div class={styles.hoverScore}>{hoverText}</div>}
    </Card>
  )
}
