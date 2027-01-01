/**
 * Painting with the mouse, a finger or the keyboard on the MapLibre map:
 * strokes, the Fill tool's clicks, the brush footprint cursor, and the
 * shortcuts.
 */
import { Point, type LngLat, type MapEventType, type MapMouseEvent, type MapTouchEvent } from "maplibre-gl"
import { signal } from "@preact/signals"
import type { LatLon } from "@whereabouts/shared/geo"
import type { GameMap } from "../map/map"
import type { PaintModel } from "./paint-model"
import type { PaintView } from "./paint-view"
import { forTabbedControl, isTyping } from "../keyboard/keys"
import { PAN_HOLD, runPaintKey, type PaintKeyTarget } from "../keyboard/shortcuts"
import { strokePoints, touchStart, TouchStep, type ScreenPoint, type StrokeProgress } from "./stroke"
import { Tool, type StrokeTool } from "./tool"
import type { Degrees, Km, Ms, Px } from "@whereabouts/shared/units"

/** How near a point a small country's answer counts as under it, for the Fill tool. */
const FILL_SMALL: Px = 12
/** The closest a stamp's cells are on screen: any finer would cost much and show nothing. */
const MIN_CELL_SPACING: Px = 3

/** The finger making a stroke. */
interface Finger {
  id: number
  startedAt: Ms
  start: Point
  reach: Px
}

interface Stroke {
  tool: StrokeTool
  last: Point | undefined
  /** Undefined for the mouse. */
  finger: Finger | undefined
}

/** Add a listener, and return what removes it. */
const listen = <K extends keyof WindowEventMap>(
  target: Window | HTMLElement,
  type: K,
  handler: (event: WindowEventMap[K]) => void
): (() => void) => {
  target.addEventListener(type, handler as EventListener)
  return () => target.removeEventListener(type, handler as EventListener)
}

export class PaintInput {
  readonly tool = signal<Tool>(Tool.PAINT)
  readonly brushRadius = signal<Px>(40)
  readonly strength = signal(1)
  /** Whether painting is currently allowed (guessing phase, not locked). */
  readonly enabled = signal(false)

  private spaceHeld = false
  /** Where a middle-button drag last was, while one pans the map. */
  private middleFrom: ScreenPoint | undefined = undefined
  private stroke: Stroke | undefined = undefined
  /** Touches a stroke carried on without: while one stays down, a resting palm, it is no part of later strokes either. */
  private readonly bystanders = new Set<number>()
  private hoverListeners = new Set<(position: LatLon) => void>()
  /** Where the mouse is over the map, so the footprint can be redrawn without it moving. */
  private pointerAt: LngLat | undefined = undefined
  /** Whether the last pointer on the map can hover: a mouse or pen, not a finger. */
  private hovering = true
  private disposers: (() => void)[] = []
  private readonly gameMap: GameMap
  private readonly model: PaintModel
  private readonly view: PaintView

  constructor(gameMap: GameMap, model: PaintModel, view: PaintView) {
    this.gameMap = gameMap
    this.model = model
    this.view = view
    const map = gameMap.map
    const onMap = <K extends keyof MapEventType>(type: K, handler: (event: MapEventType[K]) => void): (() => void) => {
      map.on(type, handler)
      return () => map.off(type, handler)
    }
    const canvas = map.getCanvasContainer()
    const onDown = (event: MapMouseEvent): void => {
      if (!this.canPaint() || event.originalEvent.button !== 0 || !gameMap.onSurface(event.point)) return
      this.beginStroke(event.point)
    }
    // MapLibre's `points` count every finger on the page; a thumb on a card or the toolbar is no part of a gesture on the map.
    const touchesOnMap = (event: MapTouchEvent): { id: number; point: Point }[] =>
      Array.from(event.originalEvent.touches).flatMap((touch, index) =>
        touch.target instanceof Node && canvas.contains(touch.target) && !this.bystanders.has(touch.identifier)
          ? [{ id: touch.identifier, point: event.points[index]! }]
          : []
      )
    const forgetLifted = (event: MapTouchEvent): void => {
      const down = new Set(Array.from(event.originalEvent.touches, (touch) => touch.identifier))
      for (const id of this.bystanders) if (!down.has(id)) this.bystanders.delete(id)
    }
    const onTouchStart = (event: MapTouchEvent): void => {
      forgetLifted(event)
      const touches = touchesOnMap(event)
      // A lift that never reached us.
      if (this.stroke?.finger && !touches.some(({ id }) => id === this.stroke?.finger?.id)) this.endStroke()
      const progress = this.progress(event)
      switch (touchStart(touches.length, this.canPaint(), progress)) {
        case TouchStep.IGNORE:
          return
        // Two fingers pan and zoom, which MapLibre handles itself once the stroke is abandoned.
        case TouchStep.ABANDON:
          this.abandonStroke(progress!)
          return
        // Prevented, MapLibre takes no pinch or two-finger tap from the new touch.
        case TouchStep.CONTINUE:
          event.preventDefault()
          for (const { id } of touches) if (id !== this.stroke?.finger?.id) this.bystanders.add(id)
          this.model.touchIgnored(progress!)
          return
        case TouchStep.BEGIN: {
          const [touch] = touches
          if (!touch || !gameMap.onSurface(touch.point)) return
          event.preventDefault()
          const finger = { id: touch.id, startedAt: event.originalEvent.timeStamp, start: touch.point, reach: 0 }
          this.beginStroke(touch.point, finger)
        }
      }
    }
    const onTouchMove = (event: MapTouchEvent): void => {
      const finger = this.stroke?.finger
      const touch = finger && touchesOnMap(event).find(({ id }) => id === finger.id)
      if (!finger || !touch) return
      event.preventDefault()
      finger.reach = Math.max(finger.reach, touch.point.dist(finger.start))
      this.strokeTo(touch.point)
      this.view.queue()
    }
    // A stroke ends when its own finger lifts, not a palm beside it.
    const onTouchEnd = (event: MapTouchEvent): void => {
      forgetLifted(event)
      const finger = this.stroke?.finger
      if (finger && Array.from(event.originalEvent.touches).some((touch) => touch.identifier === finger.id)) return
      this.endStroke()
    }
    const onMove = (event: MapMouseEvent): void => {
      const onEarth = gameMap.onSurface(event.point)
      // A tap also sends a mouse move, which shouldn't leave a footprint behind.
      if (this.hovering) {
        this.pointerAt = onEarth ? event.lngLat : undefined
        this.refreshCursor()
      }
      if (this.stroke) {
        this.strokeTo(event.point)
        this.view.queue()
      }
      if (onEarth)
        for (const listener of this.hoverListeners) listener({ lat: event.lngLat.lat, lon: event.lngLat.lng })
    }
    const onOut = (): void => {
      this.pointerAt = undefined
      this.hideCursor()
    }
    // A zoom under a still pointer (the scroll wheel) changes the footprint too.
    const onZoom = (): void => this.refreshCursor()
    const onUp = (): void => this.endStroke()
    // The Fill tool acts on a click (a tap, on a phone), so the map still drags.
    const onClick = (event: MapMouseEvent): void => {
      if (!this.canFill() || !gameMap.onSurface(event.point)) return
      this.model.fillAt(latLon(event.lngLat), this.fillReach(event.lngLat.lat))
      this.refreshCursor()
    }
    const keyTarget: PaintKeyTarget = {
      enabled: () => this.enabled.value,
      resizeBrush: (factor) => this.setBrushSize(this.brushRadius.value * factor),
      undo: () => this.model.undo(),
      redo: () => this.model.redo()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isTyping(event.target ?? undefined)) return
      if (PAN_HOLD.matches(event)) {
        if (forTabbedControl(event) || this.spaceHeld) return
        this.spaceHeld = true
        this.endStroke()
        this.applyInteraction()
        event.preventDefault()
        return
      }
      if (runPaintKey(event, keyTarget)) event.preventDefault()
    }
    // A middle-button drag pans whatever the tool, like holding Space.
    // MapLibre's own drag pan only listens to the left button.
    const onMiddleDown = (event: MouseEvent): void => {
      if (event.button !== 1) return
      event.preventDefault() // no autoscroll
      this.endStroke()
      this.middleFrom = { x: event.clientX, y: event.clientY }
      map.getContainer().dataset["panning"] = ""
      this.applyInteraction()
    }
    const onMiddleMove = (event: MouseEvent): void => {
      if (!this.middleFrom) return
      map.panBy([this.middleFrom.x - event.clientX, this.middleFrom.y - event.clientY], { duration: 0 })
      this.middleFrom = { x: event.clientX, y: event.clientY }
    }
    const onMiddleUp = (event: MouseEvent): void => {
      if (event.button !== 1 || !this.middleFrom) return
      this.middleFrom = undefined
      delete map.getContainer().dataset["panning"]
      this.applyInteraction()
    }
    const onKeyUp = (event: KeyboardEvent): void => {
      if (PAN_HOLD.matches(event)) {
        this.spaceHeld = false
        this.applyInteraction()
      }
    }
    const onPointer = (event: PointerEvent): void => {
      this.hovering = event.pointerType !== "touch"
      if (!this.hovering && this.pointerAt) {
        this.pointerAt = undefined
        this.hideCursor()
      }
    }
    this.disposers.push(
      onMap("mousedown", onDown),
      onMap("click", onClick),
      onMap("mousemove", onMove),
      onMap("mouseout", onOut),
      onMap("zoom", onZoom),
      onMap("touchstart", onTouchStart),
      onMap("touchmove", onTouchMove),
      onMap("touchend", onTouchEnd),
      onMap("touchcancel", onTouchEnd),
      listen(window, "mouseup", onUp),
      listen(canvas, "pointerdown", onPointer),
      listen(canvas, "pointermove", onPointer),
      listen(canvas, "mousedown", onMiddleDown),
      listen(window, "mousemove", onMiddleMove),
      listen(window, "mouseup", onMiddleUp),
      listen(window, "keydown", onKeyDown),
      listen(window, "keyup", onKeyUp)
    )
    this.disposers.push(
      this.tool.subscribe(() => {
        if (this.stroke) this.endStroke()
        this.applyInteraction()
      })
    )
    // [ and ] or the slider resize the brush while the mouse stays put.
    this.disposers.push(this.brushRadius.subscribe(() => this.refreshCursor()))
    this.disposers.push(
      this.enabled.subscribe((on) => {
        // Painting can be switched off mid-stroke, when the round ends. Stop
        // there, and keep a queued draw of our paint off whatever is shown next.
        if (!on) {
          this.endStroke()
          this.view.cancel()
        }
        this.applyInteraction()
      })
    )
    // No Fill tool this round: back to the brush.
    this.disposers.push(
      this.model.fillable.subscribe((on) => {
        if (!on && this.tool.value === Tool.FILL) this.tool.value = Tool.PAINT
        this.refreshCursor()
      })
    )
  }

  dispose(): void {
    for (const dispose of this.disposers) dispose()
  }

  onHover(listener: (position: LatLon) => void): () => void {
    this.hoverListeners.add(listener)
    return () => this.hoverListeners.delete(listener)
  }

  /** The player picks a tool, from the brush bar or a key. */
  chooseTool(tool: Tool): void {
    this.tool.value = tool
    this.model.toolChosen(tool)
  }

  setBrushSize(size: Px): void {
    this.brushRadius.value = Math.min(200, Math.max(6, Math.round(size)))
  }

  private canPaint(): boolean {
    return (
      this.enabled.value &&
      this.tool.value !== Tool.PAN &&
      this.tool.value !== Tool.FILL &&
      !this.spaceHeld &&
      !this.middleFrom
    )
  }

  private canFill(): boolean {
    return (
      this.enabled.value &&
      this.tool.value === Tool.FILL &&
      this.model.fillable.value &&
      !this.spaceHeld &&
      !this.middleFrom
    )
  }

  private applyInteraction(): void {
    const map = this.gameMap.map
    const canPaint = this.canPaint()
    if (canPaint) map.dragPan.disable()
    else map.dragPan.enable()
    const container = map.getContainer()
    // For the cursor (MapView.module.css).
    const brush = this.tool.value === Tool.PAINT || this.tool.value === Tool.ERASE
    const tool = this.canFill() ? Tool.FILL : canPaint && brush ? this.tool.value : undefined
    if (tool) container.dataset["tool"] = tool
    else delete container.dataset["tool"]
    this.refreshCursor()
  }

  private fillReach(lat: Degrees): Km {
    return this.gameMap.camera.pixelsToKm(FILL_SMALL, lat)
  }

  private groundBrushRadius(lat: Degrees): Km {
    return this.gameMap.camera.pixelsToKm(this.brushRadius.value, lat)
  }

  private minCellSpacing(lat: Degrees): Km {
    return this.gameMap.camera.pixelsToKm(MIN_CELL_SPACING, lat)
  }

  // ---- strokes: shared by mouse and touch -----------------------------------

  private beginStroke(point: Point, finger?: Finger): void {
    const tool = this.tool.value
    if (tool !== Tool.PAINT && tool !== Tool.ERASE) return
    this.model.beginStroke(tool)
    this.stroke = { tool, last: undefined, finger }
    this.strokeTo(point)
    this.view.queue()
  }

  private endStroke(): void {
    this.stroke = undefined
    this.model.endStroke()
  }

  /** A stroke that turned out to be the start of a pinch: end it and take its paint back. */
  private abandonStroke(progress: StrokeProgress): void {
    this.stroke = undefined
    this.model.abandonStroke(progress)
  }

  /** How far a finger's stroke has got by the time of `event`; undefined with no such stroke. */
  private progress(event: MapTouchEvent): StrokeProgress | undefined {
    const finger = this.stroke?.finger
    return finger && { age: event.originalEvent.timeStamp - finger.startedAt, reach: finger.reach }
  }

  /**
   * The cursor is the real footprint of the next stamp: the hex cells it
   * would touch, at the resolution the layer would pick. Nothing else.
   */
  private updateCursor(lngLat: LngLat): void {
    if (this.canFill()) {
      // What a click would fill, or unfill (dotted).
      const target = this.model.targetAt(latLon(lngLat), this.fillReach(lngLat.lat))
      this.gameMap.setCursorShape(target?.outline, target ? this.model.isFilled(target) : false)
      return
    }
    if (!this.canPaint()) {
      this.hideCursor()
      return
    }
    this.gameMap.setCursorFootprint(
      this.model.layer.stampCells(latLon(lngLat), this.groundBrushRadius(lngLat.lat), this.minCellSpacing(lngLat.lat)),
      this.tool.value === Tool.ERASE
    )
  }

  /** Redraw the footprint where the mouse already is, after the brush, tool or zoom changed. */
  private refreshCursor(): void {
    if (this.pointerAt) this.updateCursor(this.pointerAt)
    else this.hideCursor()
  }

  private hideCursor(): void {
    this.gameMap.setCursorFootprint(undefined)
  }

  private stampAt(lngLat: LngLat, tool: StrokeTool): void {
    const sign = tool === Tool.ERASE ? -1 : 1
    // Stamps overlap along a stroke, so scale each one down.
    this.model.stamp(
      latLon(lngLat),
      this.groundBrushRadius(lngLat.lat),
      sign * this.strength.value * 0.3,
      this.minCellSpacing(lngLat.lat)
    )
  }

  private strokeTo(point: Point): void {
    const stroke = this.stroke
    if (!stroke) return
    for (const { x, y } of strokePoints(stroke.last, point, this.brushRadius.value)) {
      const stamp = new Point(x, y)
      this.stampOnSurface(stamp, stroke.tool)
      stroke.last = stamp
    }
  }

  /** A stroke carries on across the space around a globe, painting only where it crosses the Earth. */
  private stampOnSurface(point: Point, tool: StrokeTool): void {
    if (this.gameMap.onSurface(point)) this.stampAt(this.gameMap.map.unproject(point), tool)
  }
}

const latLon = (lngLat: LngLat): LatLon => ({ lat: lngLat.lat, lon: lngLat.lng })
