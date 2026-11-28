import type { ComponentChildren } from "preact"
import { usePaint } from "../map/MapView/MapView"
import { Icon } from "../icons"

/** Submit or Done, with `extra` after it; with nothing painted, Pass. */
export const DoneButton = ({
  label,
  onDone,
  paintedTitle,
  extra,
  testId
}: {
  label: string
  onDone: () => void
  paintedTitle?: string
  extra?: ComponentChildren
  testId: string
}) => {
  const paint = usePaint()
  const empty = paint.isEmpty.value
  return (
    <button class="primary" onClick={onDone} title={empty ? undefined : paintedTitle} data-testid={testId}>
      <Icon name="check" /> {empty ? "Pass" : label}
      {!empty && extra}
    </button>
  )
}
