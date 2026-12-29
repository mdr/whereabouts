import type { AnswerParts } from "@whereabouts/shared/scoring/regions"
import { AnswerType } from "@whereabouts/shared/questions"
import kit from "../kit.module.css"

/** What a score was made of, in the dev drawer. */
export const ScoreParts = ({ parts }: { parts: AnswerParts }) => (
  <div class={kit.parts}>
    <span>
      nearness <b>{Math.round(parts.nearness)}</b>
    </span>
    {parts.type === AnswerType.AREA && (
      <span>
        covered <b>{Math.round(parts.coverage * 100)}%</b>
      </span>
    )}
  </div>
)
