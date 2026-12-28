import { useEffect, useState } from "preact/hooks"
import type { ChoosableKernel } from "@whereabouts/shared/scoring/scoring"
import type { ScoredAnswer } from "@whereabouts/shared/scoring/regions"
import { encodeCase } from "@whereabouts/shared/scoring/scoring-case"
import type { Question } from "@whereabouts/shared/questions"
import { usePaint } from "../../../ui/map/MapView/MapView"
import { paintCase } from "../paint-case"
import styles from "./CopyCase.module.css"

/** Copies the paint and its score as text, to paste into a chat about the scoring (see scoring-case.ts). */
export const CopyCase = ({
  question,
  answer,
  kernel
}: {
  question: Question
  answer: ScoredAnswer
  kernel: ChoosableKernel
}) => {
  const paint = usePaint()
  const [copied, setCopied] = useState(false)
  // Where the clipboard is out of reach (a LAN address over http), the text to copy by hand.
  const [fallback, setFallback] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = async () => {
    const text = await encodeCase(paintCase(paint, question, answer, kernel))
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setFallback(undefined)
    } catch {
      setFallback(text)
    }
  }
  return (
    <>
      <button class="small" onClick={() => void copy()} disabled={paint.isEmpty.value}>
        {copied ? "Copied" : "Copy test case"}
      </button>
      {fallback && (
        <textarea
          class={styles.caseText}
          readOnly
          rows={6}
          value={fallback}
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </>
  )
}
