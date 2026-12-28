/**
 * Every keyboard shortcut, in one table: the help card lists it, and the
 * handlers match keys against it, so the two can't disagree. The paint
 * keys also say what they do; the rest act where they belong (holding
 * Space in PaintInput, the toolbar's numbers in PaintTools, Enter in
 * useEnterKey, ? and Esc in the card).
 */

export type KeyPress = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">

/** What the paint keys act on. */
export interface PaintKeyTarget {
  /** Painting is on: the paint keys do nothing otherwise. */
  enabled(): boolean
  /** Scale the brush by `factor`. */
  resizeBrush(factor: number): void
  undo(): void
  redo(): void
}

export interface Combo {
  /** The keys as the card shows them. */
  keys: string[]
  matches(event: KeyPress): boolean
  /** A paint key's action. */
  run?: (target: PaintKeyTarget) => void
  /** Works, but left off the card. */
  unlisted?: boolean
}

export interface Shortcut {
  action: string
  combos: Combo[]
  /** Whether the combos are one per action ("/") or alternatives ("or"). */
  sep?: "/" | "or" | "to"
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent)
const MOD = isMac ? "⌘" : "Ctrl"

const withMod = (event: KeyPress): boolean => event.metaKey || event.ctrlKey
const plain = (key: string) => (event: KeyPress) => event.key === key

const paintKey = (key: string, run: (target: PaintKeyTarget) => void): Combo => ({
  keys: [key],
  matches: plain(key),
  run
})

const BRUSH_STEP = 1.25

export const PAN_HOLD: Combo = { keys: ["Space"], matches: (event) => event.code === "Space" }
export const SUBMIT: Combo = { keys: ["Enter"], matches: plain("Enter") }
const CLOSE: Combo = { keys: ["Esc"], matches: plain("Escape") }
export const TOGGLE_LIST: Combo = {
  keys: ["?"],
  matches: (event) => event.key === "?" && !event.metaKey && !event.ctrlKey && !event.altKey
}

/** Which toolbar button a number key presses, counting from 1. */
export const toolbarPosition = (event: KeyPress): number | undefined =>
  /^[1-9]$/.test(event.key) && !withMod(event) && !event.altKey ? Number(event.key) : undefined

const toolbarKey = (position: number): Combo => ({
  keys: [`${position}`],
  matches: (event) => toolbarPosition(event) === position
})

const SHORTCUTS: Shortcut[] = [
  { action: "Toolbar buttons, from the left", sep: "to", combos: [toolbarKey(1), toolbarKey(7)] },
  { action: "Pan while painting", sep: "or", combos: [PAN_HOLD, { keys: ["Middle-drag"], matches: () => false }] },
  {
    action: "Brush smaller / larger",
    sep: "/",
    combos: [
      paintKey("[", (target) => target.resizeBrush(1 / BRUSH_STEP)),
      paintKey("]", (target) => target.resizeBrush(BRUSH_STEP))
    ]
  },
  {
    action: "Undo",
    combos: [
      {
        keys: [MOD, "Z"],
        matches: (event) => withMod(event) && !event.shiftKey && event.key.toLowerCase() === "z",
        run: (target) => target.undo()
      }
    ]
  },
  {
    action: "Redo",
    sep: "or",
    combos: [
      {
        keys: [MOD, isMac ? "⇧" : "Shift", "Z"],
        matches: (event) => withMod(event) && event.shiftKey && event.key.toLowerCase() === "z",
        run: (target) => target.redo()
      },
      {
        keys: ["Ctrl", "Y"],
        matches: (event) => withMod(event) && event.key.toLowerCase() === "y",
        run: (target) => target.redo(),
        unlisted: isMac
      }
    ]
  },
  { action: "Done / next round", combos: [SUBMIT] },
  { action: "Enlarged photo back", combos: [CLOSE] },
  { action: "These shortcuts", combos: [TOGGLE_LIST] }
]

/** The card's rows. */
export const listedShortcuts = (): Shortcut[] =>
  SHORTCUTS.map((shortcut) => ({
    ...shortcut,
    combos: shortcut.combos.filter((combo) => !combo.unlisted)
  }))

/** Run the paint key `e` presses, if painting is on; whether it was one. */
export const runPaintKey = (event: KeyPress, target: PaintKeyTarget): boolean => {
  if (!target.enabled()) return false
  for (const shortcut of SHORTCUTS)
    for (const combo of shortcut.combos)
      if (combo.run && combo.matches(event)) {
        combo.run(target)
        return true
      }
  return false
}
