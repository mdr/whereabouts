import { useState } from "preact/hooks"
import type { Question } from "@whereabouts/shared/questions"
import type { ScoredAnswer } from "@whereabouts/shared/scoring/regions"
import type { ChoosableKernel } from "@whereabouts/shared/scoring/scoring"
import { encodeCase } from "@whereabouts/shared/scoring/scoring-case"
import { scoreTargets } from "../../../settings/settings"
import { Card } from "../../../ui/Card/Card"
import { downloadJsonLines } from "../../../ui/download-json-lines"
import { usePaint } from "../../../ui/map/MapView/MapView"
import { paintCase } from "../paint-case"
import { scoreTargetsTestIds } from "./ScoreTargetsTestIds"
import styles from "./ScoreTargets.module.css"

/** Collects what playtesters think their paint should score, to export for tuning the scoring. */
export const ScoreTargets = ({
  question,
  answer,
  kernel
}: {
  question: Question
  answer: ScoredAnswer
  kernel: ChoosableKernel
}) => {
  const paint = usePaint()
  const [shouldBe, setShouldBe] = useState("")
  const [note, setNote] = useState("")
  const targets = scoreTargets.value

  const save = async (event: Event) => {
    event.preventDefault()
    if (shouldBe === "" || paint.isEmpty.value) return
    const scoringCase = paintCase(paint, question, answer, kernel)
    const wanted = Number(shouldBe)
    const why = note.trim()
    setShouldBe("")
    setNote("")
    const text = await encodeCase(scoringCase)
    scoreTargets.value = [
      ...scoreTargets.value,
      {
        label: question.label,
        score: scoringCase.score,
        shouldBe: wanted,
        ...(why ? { note: why } : {}),
        case: text,
        at: new Date().toISOString()
      }
    ]
  }

  return (
    <Card title="What should this score?">
      <form class={styles.form} onSubmit={(event) => void save(event)}>
        <label>
          It should be about
          <input
            type="number"
            required
            min={0}
            max={1000}
            value={shouldBe}
            onInput={(event) => setShouldBe(event.currentTarget.value)}
            data-testid={scoreTargetsTestIds.shouldBeInput}
          />
        </label>
        <textarea
          rows={2}
          aria-label="Why"
          placeholder="Why? (optional)"
          value={note}
          onInput={(event) => setNote(event.currentTarget.value)}
          data-testid={scoreTargetsTestIds.noteInput}
        />
        <button class="small" disabled={paint.isEmpty.value} data-testid={scoreTargetsTestIds.saveButton}>
          Save
        </button>
      </form>
      {targets.length > 0 && (
        <>
          <ul class={styles.saved}>
            {[...targets].reverse().map((target) => (
              <li key={target.at} title={target.note} data-testid={scoreTargetsTestIds.saved}>
                <span>
                  {target.label}: got {Math.round(target.score)}, should be {target.shouldBe}
                </span>
                <button
                  type="button"
                  class="small"
                  aria-label={`Remove ${target.label}, should be ${target.shouldBe}`}
                  onClick={() => (scoreTargets.value = scoreTargets.value.filter((other) => other !== target))}
                  data-testid={scoreTargetsTestIds.removeButton}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            class="small"
            onClick={() => downloadJsonLines("score-targets", targets)}
            data-testid={scoreTargetsTestIds.exportButton}
          >
            Export {targets.length} saved
          </button>
        </>
      )}
    </Card>
  )
}
