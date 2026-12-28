import { describe, expect, it, vi, type Mock } from "vite-plus/test"
import { listedShortcuts, runPaintKey, TOGGLE_LIST, toolbarPosition, type KeyPress } from "./shortcuts"

const press = (key: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  key,
  code: "",
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...mods
})

const makeTarget = ({ enabled = true } = {}): {
  enabled: () => boolean
  resizeBrush: Mock<(factor: number) => void>
  undo: Mock
  redo: Mock
} => ({
  enabled: () => enabled,
  resizeBrush: vi.fn<(factor: number) => void>(),
  undo: vi.fn(),
  redo: vi.fn()
})

describe("the paint keys", () => {
  it("undo with Ctrl+Z, and redo with Ctrl+Shift+Z or Ctrl+Y", () => {
    const target = makeTarget()
    runPaintKey(press("z", { ctrlKey: true }), target)
    expect(target.undo).toHaveBeenCalledTimes(1)
    expect(target.redo).not.toHaveBeenCalled()
    runPaintKey(press("Z", { ctrlKey: true, shiftKey: true }), target)
    runPaintKey(press("y", { metaKey: true }), target)
    expect(target.redo).toHaveBeenCalledTimes(2)
    expect(target.undo).toHaveBeenCalledTimes(1)
  })

  it("shrink the brush with [ and grow it with ]", () => {
    const target = makeTarget()
    runPaintKey(press("["), target)
    runPaintKey(press("]"), target)
    const [smaller, larger] = target.resizeBrush.mock.calls.map(([factor]) => factor)
    expect(smaller).toBeLessThan(1)
    expect(larger).toBeGreaterThan(1)
  })

  it("do nothing while painting is off", () => {
    const target = makeTarget({ enabled: false })
    expect(runPaintKey(press("z", { ctrlKey: true }), target)).toBe(false)
    expect(runPaintKey(press("]"), target)).toBe(false)
    expect(target.undo).not.toHaveBeenCalled()
    expect(target.resizeBrush).not.toHaveBeenCalled()
  })

  it("leave other keys alone", () => {
    const target = makeTarget()
    expect(runPaintKey(press("z"), target)).toBe(false)
    expect(runPaintKey(press("Enter"), target)).toBe(false)
    expect(runPaintKey(press("?"), target)).toBe(false)
  })
})

describe("the toolbar keys", () => {
  it("are the numbers, by position", () => {
    expect(["1", "4", "7"].map((key) => toolbarPosition(press(key)))).toEqual([1, 4, 7])
    expect(["0", "a", "F1", "Enter"].map((key) => toolbarPosition(press(key)))).toEqual(Array(4).fill(undefined))
  })

  it("leave the browser's own Ctrl, ⌘ and Alt with a number alone", () => {
    for (const mod of ["ctrlKey", "metaKey", "altKey"] as const)
      expect(toolbarPosition(press("4", { [mod]: true }))).toBeUndefined()
  })
})

describe("the listed shortcuts", () => {
  it("list Enter, which locks in a guess and goes on from a reveal", () => {
    expect(listedShortcuts().map((shortcut) => shortcut.action)).toContain("Done / next round")
  })

  it("list every paint key that works", () => {
    const listed = listedShortcuts().flatMap((shortcut) => shortcut.combos.map((combo) => combo.keys.join("+")))
    expect(listed).toEqual(expect.arrayContaining(["1", "7", "[", "]", "Ctrl+Z", "Ctrl+Shift+Z", "Ctrl+Y"]))
  })
})

describe("the shortcuts card key", () => {
  it("is ? alone, not with Ctrl, Meta or Alt", () => {
    expect(TOGGLE_LIST.matches(press("?"))).toBe(true)
    expect(TOGGLE_LIST.matches(press("?", { ctrlKey: true }))).toBe(false)
    expect(TOGGLE_LIST.matches(press("?", { metaKey: true }))).toBe(false)
    expect(TOGGLE_LIST.matches(press("?", { altKey: true }))).toBe(false)
  })
})
