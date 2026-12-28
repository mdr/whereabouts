/**
 * The player's paint (PaintModel) on the MapLibre map: drawn there as it
 * changes (PaintView) and painted there with the brush (PaintInput). Screens
 * configure it and read its signals; it never knows about game phases.
 */
import type { Signal } from "@preact/signals"
import type { CssColour } from "@whereabouts/shared/colours"
import type { PaintLayer } from "@whereabouts/shared/paint/paint"
import type { GridAnswer } from "@whereabouts/shared/scoring/scoring-grid"
import type { LatLon } from "@whereabouts/shared/geo"
import type { GameMap } from "../map/map"
import { FillChange, PaintModel } from "./paint-model"
import { PaintView } from "./paint-view"
import { PaintInput } from "./paint-input"
import type { Tool } from "./tool"
import type { Km, Px } from "@whereabouts/shared/units"
import { sound } from "../sound/sound"
import type { Telemetry } from "../telemetry/telemetry"

export class PaintController extends PaintModel {
  readonly gameMap: GameMap
  private readonly view: PaintView
  private readonly input: PaintInput
  readonly tool: Signal<Tool>
  readonly brushRadius: Signal<Px>
  readonly strength: Signal<number>
  readonly enabled: Signal<boolean>

  constructor(gameMap: GameMap, telemetry: Pick<Telemetry, "logger" | "analytics">) {
    super(telemetry)
    this.gameMap = gameMap
    this.view = new PaintView(gameMap, this)
    this.input = new PaintInput(gameMap, this, this.view)
    this.tool = this.input.tool
    this.brushRadius = this.input.brushRadius
    this.strength = this.input.strength
    this.enabled = this.input.enabled
  }

  override dispose(): void {
    super.dispose()
    this.view.dispose()
    this.input.dispose()
  }

  protected override changed(): void {
    this.view.queue()
  }

  override fillAt(at: LatLon, reach: Km): FillChange | undefined {
    const change = super.fillAt(at, reach)
    if (change === FillChange.FILLED) sound.play("splat")
    return change
  }

  override reset(answer: GridAnswer): void {
    super.reset(answer)
    this.view.draw()
  }

  showLayers(entries: { layer: PaintLayer; colour: CssColour }[]): GeoJSON.FeatureCollection {
    return this.view.showLayers(entries)
  }

  showColoured(features: GeoJSON.Feature[]): GeoJSON.FeatureCollection {
    return this.view.showColoured(features)
  }

  showOwn(colour?: CssColour): void {
    this.view.showOwn(colour)
  }

  onHover(listener: (position: LatLon) => void): () => void {
    return this.input.onHover(listener)
  }

  setBrushSize(size: Px): void {
    this.input.setBrushSize(size)
  }

  chooseTool(tool: Tool): void {
    this.input.chooseTool(tool)
  }
}
