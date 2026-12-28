import type { ScoredAnswer } from "@whereabouts/shared/scoring/regions"
import type { Question } from "@whereabouts/shared/questions"
import { Card } from "../../ui/Card/Card"
import kit from "../../ui/kit.module.css"
import { cheatLiveScore } from "../../settings/settings"
import { CopyCase } from "./CopyCase/CopyCase"

export const Cheats = ({ question, answer }: { question: Question; answer: ScoredAnswer }) => (
  <Card title="Cheats">
    <label class={kit.check}>
      <input
        type="checkbox"
        checked={cheatLiveScore.value}
        onChange={(event) => (cheatLiveScore.value = event.currentTarget.checked)}
      />{" "}
      Show live score and the real answer while painting
    </label>
    <CopyCase question={question} answer={answer} />
  </Card>
)
