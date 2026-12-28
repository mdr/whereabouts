import type { ComponentChildren } from "preact"
import { useEffect } from "preact/hooks"
import { useElementRef } from "../../../element-ref"
import type { HintBand } from "@whereabouts/shared/hints"
import type { MapDetail } from "@whereabouts/shared/protocol/config"
import type { Surface } from "@whereabouts/shared/questions"
import { usePaint } from "../../MapView/MapView"
import { HudBottom } from "../../Hud/Hud"
import styles from "./PaintTools.module.css"
import { isTyping } from "../../../../keyboard/keys"
import { toolbarPosition } from "../../../../keyboard/shortcuts"
import { Tool } from "../../../../paint/tool"
import { Icon, type IconName } from "../../../icons"
import { canTrim, clearPaint } from "../../../../paint/paint-commands"
import { Shortcuts } from "../../Shortcuts/Shortcuts"
import { ShortcutsButton } from "../../ShortcutsButton/ShortcutsButton"
import { paintToolsTestIds } from "./PaintToolsTestIds"
import { FILL_NOUN, PASS_NOTE } from "../../../../round/round-words"
import { FillType } from "../../../../paint/fill-target"
import { ToolLabel } from "../ToolLabel/ToolLabel"
import { Trim } from "../Trim"
import { TrimToHint } from "../TrimToHint/TrimToHint"

const TOOL_ICON: Record<Tool, IconName> = {
  [Tool.PAN]: "hand",
  [Tool.PAINT]: "brush",
  [Tool.ERASE]: "eraser",
  [Tool.FILL]: "bucket"
}
const TOOL_LABEL: Record<Tool, string> = {
  [Tool.PAN]: "Pan",
  [Tool.PAINT]: "Paint",
  [Tool.ERASE]: "Erase",
  [Tool.FILL]: "Fill"
}
const toolHint = (tool: Tool, fillType: FillType | undefined): string => {
  switch (tool) {
    case Tool.PAN:
      return "Pan the map. Hold Space to pan while painting."
    case Tool.PAINT:
      return "Paint where you think it is. Paint again to weight an area more."
    case Tool.ERASE:
      return "Erase paint"
    case Tool.FILL:
      return `Fill a whole ${FILL_NOUN[fillType ?? FillType.COUNTRY]}. Fill several if unsure; click a filled one to take it off.`
  }
}

/**
 * The player-facing brush bar: tool, clear, brush size, undo/redo, and
 * whatever action buttons the screen passes in (done, next). A number key
 * presses the button in that place from the left.
 *
 * `surface`: what the answer is painted on; on a lake or sea, Trim land replaces Trim sea.
 * `detail`: what the map shows, as a trim must not give away more (see canTrim).
 * `hint`: the band of a hint taken this round, offered as a trim too.
 * `canPass`: done with nothing painted is a pass, so say what that scores.
 */
export const PaintTools = ({
  children,
  surface,
  detail,
  hint,
  canPass
}: {
  children?: ComponentChildren
  surface: Surface
  detail: MapDetail
  hint?: HintBand
  canPass?: boolean
}) => {
  const paint = usePaint()
  const activeTool = paint.tool.value
  const enabled = paint.enabled.value
  const toolButton = (tool: Tool) => (
    <button
      key={tool}
      class={tool === activeTool ? "active" : undefined}
      aria-pressed={tool === activeTool}
      title={toolHint(tool, paint.fillType.value)}
      onClick={() => paint.chooseTool(tool)}
      disabled={!enabled}
      data-testid={paintToolsTestIds.toolButton}
      data-tool={tool}
    >
      <Icon name={TOOL_ICON[tool]} /> <ToolLabel>{TOOL_LABEL[tool]}</ToolLabel>
    </button>
  )
  const tools = useElementRef<HTMLDivElement>()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const position = toolbarPosition(event)
      if (position === undefined || isTyping(event.target ?? undefined)) return
      // Behind the shortcuts card or an enlarged photo, the paint can't be seen changing.
      if (document.querySelector("dialog:modal")) return
      const button = tools.current?.querySelectorAll("button")[position - 1]
      if (!button) return
      button.click()
      event.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [tools])
  return (
    <HudBottom note={canPass && paint.isEmpty.value ? PASS_NOTE : undefined}>
      <div class={styles.tools} ref={tools}>
        {[Tool.PAN, Tool.PAINT, Tool.ERASE].map(toolButton)}
        <button
          title="Clear all paint (Undo brings it back)"
          onClick={() => clearPaint(paint)}
          disabled={!enabled}
          data-testid={paintToolsTestIds.clearButton}
        >
          <Icon name="trash" /> <ToolLabel>Clear</ToolLabel>
        </button>
        {canTrim(surface, detail) && <Trim enabled={enabled} surface={surface} />}
        {/* After the buttons nearly every round has, so that their number keys stay the same. */}
        {paint.fillable.value && toolButton(Tool.FILL)}
        {hint && <TrimToHint enabled={enabled} band={hint} />}
      </div>
      <label class={styles.brush} title="Brush size ([ and ] also work)">
        <span>Brush</span>
        <input
          type="range"
          min={6}
          max={200}
          step={1}
          value={paint.brushRadius.value}
          disabled={!enabled}
          onInput={(event) => paint.setBrushSize(Number(event.currentTarget.value))}
        />
      </label>
      <span class={styles.history}>
        <button
          class={styles.iconOnly}
          title="Undo (Ctrl+Z or ⌘Z)"
          aria-label="Undo"
          onClick={() => paint.undo()}
          disabled={!enabled || !paint.canUndo.value}
        >
          <Icon name="undo" />
        </button>
        <button
          class={styles.iconOnly}
          title="Redo (Ctrl+Shift+Z, ⌘⇧Z or Ctrl+Y)"
          aria-label="Redo"
          onClick={() => paint.redo()}
          disabled={!enabled || !paint.canRedo.value}
        >
          <Icon name="redo" />
        </button>
      </span>
      <ShortcutsButton />
      <Shortcuts />
      {children}
    </HudBottom>
  )
}
