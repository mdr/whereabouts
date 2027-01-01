/**
 * One player's paint for a round, with its undo history, the countries or
 * islands the Fill tool has filled, and the trims. Knows nothing of the map: the paint
 * controller draws it and feeds it strokes.
 */
import { answerScale, type ScaledAnswer } from "@whereabouts/shared/questions"
import { batch, computed, signal, type ReadonlySignal } from "@preact/signals"
import { FILL_DENSITY } from "@whereabouts/shared/paint/fill"
import { paintBlobs } from "@whereabouts/shared/paint/blobs"
import { PaintLayer } from "@whereabouts/shared/paint/paint"
import { paintAmount, trimLand, trimSea, type LandMask, type WaterMask } from "@whereabouts/shared/paint/land"
import { trimToHint, type HintBand } from "@whereabouts/shared/hints"
import type { H3Cell } from "@whereabouts/shared/h3"
import type { LatLon } from "@whereabouts/shared/geo"
import type { StrokeTool, Tool } from "./tool"
import type { StrokeProgress } from "./stroke"
import type { FillTarget, FillType, Filler } from "./fill-target"
import type { Km, Ms } from "@whereabouts/shared/units"
import type { TimeoutHandle } from "@whereabouts/shared/timeout"
import { ANALYTICS_CODES, WEB_LOG_CODES } from "@whereabouts/shared/telemetry/web-codes"
import type { Telemetry } from "../telemetry/telemetry"

const HISTORY_LIMIT = 50
/** Cells all the undo and redo steps may hold between them: finely painted rounds would hold millions. */
const HISTORY_CELL_BUDGET = 300_000
const SETTLE: Ms = 200

export enum FillChange {
  FILLED = "FILLED",
  UNFILLED = "UNFILLED"
}

/** Which trim a player pressed. */
export enum TrimKind {
  SEA = "SEA",
  LAND = "LAND",
  HINT = "HINT"
}

/** One undo step: the cells, and what is filled. */
interface Snapshot {
  cells: Map<H3Cell, number>
  fills: Map<string, H3Cell[]>
}

/**
 * A value read from the layer, recomputed when `version` changes. The layer
 * is mutated in place, which no signal can see, so every change to it bumps
 * a version counter, and this is the one place that reads a counter only to
 * depend on it.
 */
const following = <T>(version: ReadonlySignal<number>, read: () => T): ReadonlySignal<T> =>
  computed(() => {
    // oxlint-disable-next-line typescript/no-unused-expressions -- the read is the dependency
    version.value
    return read()
  })

export class PaintModel {
  /** Increments whenever the paint changes (see `changed`); cheap dependency for panels. */
  readonly version = signal(0)
  /**
   * Follows `version` about 200 ms after the last change. Panels that do
   * heavier work per update (blob detection, live scoring) depend on this so
   * they do not run on every animation frame mid-stroke.
   */
  readonly settledVersion = signal(0)
  /** Whether nothing is painted. */
  readonly isEmpty = following(this.version, () => this.layer.isEmpty)
  /** The layer's size and resolutions, for the dev panel. */
  readonly stats = following(this.version, () => ({
    size: this.layer.size,
    resolutionCounts: this.layer.resolutionCounts()
  }))
  /** The painted cells as of `settledVersion`, for live scoring. */
  readonly settledCells = following(this.settledVersion, () => [...this.layer.toCells()])
  /** Connected blobs as of `settledVersion`, largest first; none when nothing is painted. */
  readonly settledBlobs = following(this.settledVersion, () => paintBlobs(this.layer))
  /** The tool of the stroke being held, or undefined; drives the spray and eraser sounds. */
  readonly stroking = signal<StrokeTool | undefined>(undefined)
  /** The current question's distance scale (used by dev tooling). */
  readonly scale = signal<Km>(100)
  private readonly _fillType = signal<FillType | undefined>(undefined)
  /** What the Fill tool fills, when it is offered (see `offerFill`). */
  readonly fillType: ReadonlySignal<FillType | undefined> = this._fillType
  /** Whether the Fill tool is offered. */
  readonly fillable: ReadonlySignal<boolean> = computed(() => this._fillType.value !== undefined)
  private readonly _canUndo = signal(false)
  readonly canUndo: ReadonlySignal<boolean> = this._canUndo
  private readonly _canRedo = signal(false)
  readonly canRedo: ReadonlySignal<boolean> = this._canRedo

  private _layer = new PaintLayer()
  private readonly fillers = new Map<FillType, Filler>()
  private filler: Filler | undefined = undefined
  /** What is filled, by its id, with the cells each was filled with. */
  private fills = new Map<string, H3Cell[]>()
  private undoStack: Snapshot[] = []
  private redoStack: Snapshot[] = []
  private settleTimer: TimeoutHandle | undefined = undefined
  private readonly unsubscribe: () => void
  protected readonly telemetry: Pick<Telemetry, "logger" | "analytics">

  constructor(telemetry: Pick<Telemetry, "logger" | "analytics">) {
    this.telemetry = telemetry
    this.unsubscribe = this.version.subscribe((version) => {
      clearTimeout(this.settleTimer)
      this.settleTimer = setTimeout(() => {
        this.settleTimer = undefined
        this.settledVersion.value = version
      }, SETTLE)
    })
  }

  get layer(): PaintLayer {
    return this._layer
  }

  dispose(): void {
    clearTimeout(this.settleTimer)
    this.unsubscribe()
  }

  /** The paint changed: by default `version` moves at once. */
  protected changed(): void {
    this.publish()
  }

  /** Count the paint's changes so far in `version`. */
  publish(): void {
    this.version.value++
  }

  /** Start a fresh layer for a question. */
  reset(answer: ScaledAnswer): void {
    const scale = answerScale(answer)
    this.telemetry.logger.info(WEB_LOG_CODES.paint.reset, "paint started afresh", {
      hadPaint: !this._layer.isEmpty,
      undoSteps: this.undoStack.length,
      scaleKm: scale
    })
    batch(() => {
      this.scale.value = scale
      this._layer = new PaintLayer()
      this.fills = new Map()
      this.version.value++
      this.clearHistory()
    })
  }

  /** Replace the paint with these cells, as a fresh start: nothing filled and nothing to undo. */
  restore(cells: Record<H3Cell, number>): void {
    this.telemetry.logger.info(WEB_LOG_CODES.paint.restored, "paint restored from the server", {
      hadPaint: !this._layer.isEmpty,
      undoSteps: this.undoStack.length,
      restoredCells: Object.keys(cells).length
    })
    batch(() => {
      this._layer = PaintLayer.fromRecord(cells)
      this.fills = new Map()
      this.version.value++
      this.clearHistory()
    })
  }

  clear(): void {
    this.telemetry.analytics.track(ANALYTICS_CODES.paint.cleared, "cleared the paint", {
      hadPaint: !this._layer.isEmpty,
      undoSteps: this.undoStack.length
    })
    if (this._layer.isEmpty) return
    this.pushHistory()
    this._layer.clear()
    this.fills = new Map()
    this.changed()
  }

  // ---- the Fill tool --------------------------------------------------------

  /** What to fill countries or islands with; the first of each type is kept. */
  useFiller(filler: Filler): void {
    if (!this.fillers.has(filler.type)) this.fillers.set(filler.type, filler)
  }

  /** Offer the Fill tool for countries or islands, once they are given; undefined takes it away. */
  offerFill(type: FillType | undefined): void {
    this.filler = type && this.fillers.get(type)
    this._fillType.value = this.filler?.type
  }

  /** What a fill at this point would fill, or a small one within `reach` of it. */
  targetAt(at: LatLon, reach: Km): FillTarget | undefined {
    return this.filler?.targetAt(at, reach)
  }

  isFilled(target: FillTarget): boolean {
    return this.fills.has(target.id)
  }

  /**
   * Fill what is at a point with an even coat (see fill.ts), or take the
   * fill off if it is already filled; one undoable step. Nothing at sea.
   */
  fillAt(at: LatLon, reach: Km): FillChange | undefined {
    const target = this.targetAt(at, reach)
    return target && this.fill(target)
  }

  /** As fillAt, from outside the map: a small country counts within `near`. */
  fillOutside(at: LatLon, near: Km): FillChange | undefined {
    return this.fillAt(at, near)
  }

  private fill(target: FillTarget): FillChange {
    this.pushHistory()
    const filled = this.fills.get(target.id)
    let change: FillChange
    if (filled) {
      this._layer.removeCoat(filled, FILL_DENSITY)
      this.fills.delete(target.id)
      change = FillChange.UNFILLED
    } else {
      const cells = target.cells()
      this._layer.addCoat(cells, FILL_DENSITY)
      this.fills.set(target.id, cells)
      change = FillChange.FILLED
    }
    this.changed()
    this.telemetry.analytics.track(ANALYTICS_CODES.paint.filled, "filled with the Fill tool", { change })
    return change
  }

  // ---- trims ----------------------------------------------------------------

  /**
   * Drop the paint out at sea (see land.ts) as one undoable step. Returns
   * the share of the paint's mass removed: 0 when there was none at sea.
   */
  trimSea(mask: LandMask): number {
    return this.keepOnly(TrimKind.SEA, trimSea(this._layer.cells, mask))
  }

  /** Drop the paint on dry land, for a lake or sea, as trimSea drops it at sea. */
  trimLand(mask: WaterMask): number {
    return this.keepOnly(TrimKind.LAND, trimLand(this._layer.cells, mask))
  }

  /** Drop the paint outside a hint's band, as trimSea drops it at sea. */
  trimToHint(band: HintBand): number {
    return this.keepOnly(TrimKind.HINT, trimToHint(this._layer.cells, band))
  }

  private keepOnly(trim: TrimKind, kept: Map<H3Cell, number>): number {
    const share = 1 - paintAmount(kept) / paintAmount(this._layer.cells)
    const removed = share > 1e-9 ? share : 0
    this.telemetry.analytics.track(ANALYTICS_CODES.paint.trimmed, "trimmed the paint", {
      trim,
      removedPercent: Math.round(removed * 100)
    })
    if (removed === 0) return 0
    this.pushHistory()
    this._layer.replaceCells(kept)
    this.changed()
    return share
  }

  /** A player picked a tool, as opposed to a round starting on one. */
  toolChosen(tool: Tool): void {
    this.telemetry.analytics.track(ANALYTICS_CODES.paint.toolChosen, "chose a tool", { tool })
  }

  // ---- strokes --------------------------------------------------------------

  /** One undo step for every stamp until `endStroke`. */
  beginStroke(tool: StrokeTool): void {
    this.pushHistory()
    this.stroking.value = tool
  }

  /** Negative strength erases. Cells are no closer than `minSpacing`. */
  stamp(at: LatLon, radius: Km, strength: number, minSpacing?: Km): void {
    this._layer.stamp(at, radius, strength, minSpacing)
    this.changed()
  }

  endStroke(): void {
    this.stroking.value = undefined
  }

  /** End a stroke and take its paint back, leaving nothing to redo. */
  abandonStroke(stroke: StrokeProgress): void {
    this.telemetry.logger.info(WEB_LOG_CODES.paint.strokeTakenBack, "a stroke was taken back for a pinch", {
      strokeMs: Math.round(stroke.age),
      reachPx: Math.round(stroke.reach)
    })
    this.endStroke()
    this.stepBack()
    this.redoStack.pop()
    this.syncHistoryFlags()
  }

  /** A touch landed during a stroke that carried on without it. */
  touchIgnored(stroke: StrokeProgress): void {
    this.telemetry.logger.info(WEB_LOG_CODES.paint.touchIgnored, "a stroke carried on past another touch", {
      strokeMs: Math.round(stroke.age),
      reachPx: Math.round(stroke.reach)
    })
  }

  // ---- undo / redo: one entry per stroke, clear, fill or trim ---------------

  private snapshot(): Snapshot {
    return { cells: new Map(this._layer.cells), fills: new Map(this.fills) }
  }

  private restoreSnapshot(snapshot: Snapshot): void {
    this._layer.replaceCells(snapshot.cells)
    this.fills = snapshot.fills
  }

  private pushHistory(): void {
    this.undoStack.push(this.snapshot())
    this.redoStack = []
    this.boundHistory()
    this.syncHistoryFlags()
  }

  /** Drop the oldest steps over the limits, always keeping one. */
  private boundHistory(): void {
    let cells = [...this.undoStack, ...this.redoStack].reduce((sum, step) => sum + step.cells.size, 0)
    while (
      this.undoStack.length + this.redoStack.length > 1 &&
      (this.undoStack.length + this.redoStack.length > HISTORY_LIMIT || cells > HISTORY_CELL_BUDGET)
    ) {
      const stack = this.undoStack.length > 0 ? this.undoStack : this.redoStack
      cells -= stack.shift()!.cells.size
    }
  }

  private clearHistory(): void {
    this.undoStack = []
    this.redoStack = []
    this.syncHistoryFlags()
  }

  undo(): void {
    if (this.stepBack())
      this.telemetry.analytics.track(ANALYTICS_CODES.paint.undone, "undid", { undoSteps: this.undoStack.length })
  }

  private stepBack(): boolean {
    const previous = this.undoStack.pop()
    if (!previous) return false
    this.redoStack.push(this.snapshot())
    this.restoreSnapshot(previous)
    this.boundHistory()
    this.syncHistoryFlags()
    this.changed()
    return true
  }

  redo(): void {
    const next = this.redoStack.pop()
    if (!next) return
    this.undoStack.push(this.snapshot())
    this.restoreSnapshot(next)
    this.boundHistory()
    this.syncHistoryFlags()
    this.changed()
    this.telemetry.analytics.track(ANALYTICS_CODES.paint.redone, "redid", { undoSteps: this.undoStack.length })
  }

  private syncHistoryFlags(): void {
    this._canUndo.value = this.undoStack.length > 0
    this._canRedo.value = this.redoStack.length > 0
  }
}
