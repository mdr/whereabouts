/**
 * The land mask behind the "Trim sea" button: the H3 resolution-6 cells (about
 * 7 km across) that touch land, compacted (land.json, built by
 * scripts/build-land.ts). A painted cell of any resolution is "near land"
 * when it overlaps the mask; trimming keeps only those, so sea paint more
 * than about 7 km from land goes. The mask holds the cell of every answer, so paint
 * on an answer is never trimmed, even one between islands (a test checks every
 * answer).
 *
 * Trimming is the player's choice, like the eraser, not a free gain: a blob
 * centred on a coastal answer loses its sea side and leans inland, which the
 * point rule scores lower (Malta, painted twice its tolerance across, 899
 * down to 815 in testing; Cape Town 899 to 866), while island and flag
 * answers often gain (Palau's flag 900 to 992). Whole countries nearly
 * always gain.
 */
import {
  cellArea,
  cellToChildren,
  cellToParent,
  getResolution,
  h3Cell,
  h3Resolution,
  resolutionsTo,
  type H3Cell,
  type H3Resolution
} from "../h3.ts"
import { Surface } from "../questions.ts"

export interface LandMaskData {
  /** The mask's finest resolution. */
  resolution: number
  /** Compacted cells: each at resolution or coarser. */
  cells: string[]
}

export class LandMask {
  /** The mask's finest resolution. */
  readonly resolution: H3Resolution
  private readonly cells: Set<H3Cell>
  /** Every strict ancestor of a mask cell: a coarse cell with land somewhere inside. */
  private readonly ancestors = new Set<H3Cell>()

  constructor(data: LandMaskData) {
    this.resolution = h3Resolution(data.resolution)
    this.cells = new Set(data.cells.map(h3Cell))
    for (const cell of this.cells)
      for (const resolution of resolutionsTo(getResolution(cell) - 1))
        this.ancestors.add(cellToParent(cell, resolution))
  }

  /** Whether any of this cell is within the mask. */
  nearLand(cell: H3Cell): boolean {
    const resolution = getResolution(cell)
    for (const level of resolutionsTo(Math.min(resolution, this.resolution)))
      if (this.cells.has(level === resolution ? cell : cellToParent(cell, level))) return true
    return resolution < this.resolution && this.ancestors.has(cell)
  }
}

/**
 * The paint without its cells out at sea. A cell coarser than the mask that
 * is partly at sea (a big brush at world zoom lays cells 100 km across) is
 * split into its children that are near land, at the same density (see
 * keepCells). Where a split child meets a painted cell of its own, their
 * densities add, as overlapping cells always do.
 */
export const trimSea = (cells: ReadonlyMap<H3Cell, number>, mask: LandMask): Map<H3Cell, number> => {
  const nearLand = (cell: H3Cell): boolean => mask.nearLand(cell)
  return keepCells(cells, { meets: nearLand, keeps: nearLand }, mask.resolution)
}

/**
 * The mask behind "Trim land", in a lake or sea round: the H3 resolution-6 cells
 * wholly on land, compacted (water.json, built by scripts/build-water.ts). In
 * a lake round a cell a quarter or more lake is wet too, as is any cell a lake
 * round's outline touches; a sea round ignores lakes, or Finland's would keep
 * a Baltic blob's paint. Every cell a sea round paints is wet in every round,
 * so a sea painted exactly is never trimmed. The land mask cannot serve: its
 * cells touch land, not lie wholly on it.
 */
export interface WaterMaskData {
  resolution: number
  /** Dry in every round. Compacted cells: each at resolution or coarser. */
  dry: string[]
  /** Wet only by lakes: dry in a sea round. Compacted likewise. */
  lakes: string[]
}

export class WaterMask {
  readonly resolution: H3Resolution
  private readonly dry: Set<H3Cell>
  /** Every strict ancestor of a dry cell: a coarse cell with dry land somewhere inside. */
  private readonly dryAncestors = new Set<H3Cell>()

  constructor(data: WaterMaskData, surface: Surface.SEA | Surface.LAKE) {
    this.resolution = h3Resolution(data.resolution)
    this.dry = new Set((surface === Surface.SEA ? [...data.dry, ...data.lakes] : data.dry).map(h3Cell))
    for (const cell of this.dry)
      for (const resolution of resolutionsTo(getResolution(cell) - 1))
        this.dryAncestors.add(cellToParent(cell, resolution))
  }

  /** Whether any of this cell is outside the dry cells. Compaction puts any cell wholly dry, or an ancestor, in the set. */
  nearWater(cell: H3Cell): boolean {
    const resolution = getResolution(cell)
    for (const level of resolutionsTo(Math.min(resolution, this.resolution)))
      if (this.dry.has(level === resolution ? cell : cellToParent(cell, level))) return false
    return true
  }

  /** The share of this cell's mask cells that are wet: 0 or 1 at the mask's resolution or finer. */
  wetShare(cell: H3Cell): number {
    if (!this.nearWater(cell)) return 0
    const resolution = getResolution(cell)
    if (resolution >= this.resolution || !this.dryAncestors.has(cell)) return 1
    const children = cellToChildren(cell, h3Resolution(resolution + 1))
    return children.reduce((sum, child) => sum + this.wetShare(child), 0) / children.length
  }
}

/**
 * Paint coarser than the mask stays only where this much of it is wet (3 of
 * a cell's 7 children): keeping it for any wet child left a fringe of land
 * round seas, wider in lake country.
 */
const MIN_WET_SHARE = 0.4

/** The paint without its cells on dry land, split as trimSea splits. */
export const trimLand = (cells: ReadonlyMap<H3Cell, number>, mask: WaterMask): Map<H3Cell, number> =>
  keepCells(
    cells,
    // A cell is split if it has any water, and its children judged by how much.
    { meets: (cell) => mask.nearWater(cell), keeps: (cell) => mask.wetShare(cell) >= MIN_WET_SHARE },
    mask.resolution
  )

/** The most levels a trim splits a cell by: further would be thousands of cells for one. */
const SPLIT_LEVELS = 2

/** How a trim judges a cell. */
export interface Trim {
  /** Whether any of a cell to be split is wanted. */
  meets: (cell: H3Cell) => boolean
  /** Whether a cell that is not split, or a piece of one, stays. */
  keeps: (cell: H3Cell) => boolean
}

/**
 * The paint in the cells a trim keeps. A cell is split at most SPLIT_LEVELS
 * levels, and no finer than `finest`: one the trim wants only some pieces of
 * becomes those pieces. A cell already that fine is judged as it is.
 */
export const keepCells = (
  cells: ReadonlyMap<H3Cell, number>,
  { meets, keeps }: Trim,
  finest: H3Resolution
): Map<H3Cell, number> => {
  const kept = new Map<H3Cell, number>()
  const add = (h: H3Cell, v: number): Map<H3Cell, number> => kept.set(h, (kept.get(h) ?? 0) + v)
  for (const [h, v] of cells) {
    const resolution = getResolution(h)
    const target = Math.min(resolution + SPLIT_LEVELS, finest)
    if (resolution >= target) {
      if (keeps(h)) add(h, v)
      continue
    }
    if (!meets(h)) continue
    const children = cellToChildren(h, h3Resolution(target))
    const wanted = children.filter(keeps)
    if (wanted.length === children.length) add(h, v)
    else for (const c of wanted) add(c, v)
  }
  return kept
}

/** How much paint there is, in intensity × km²: intensity is a density, so a cell holds intensity times its area. */
export const paintAmount = (cells: ReadonlyMap<H3Cell, number>): number => {
  let sum = 0
  for (const [h, v] of cells) sum += v * cellArea(h)
  return sum
}
