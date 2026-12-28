/** Some cells of one resolution of a scoring grid, and the sharing of coarser paint over them. */
import {
  cellArea,
  cellToChildren,
  cellToParent,
  finerResolution,
  getResolution,
  type H3Cell,
  type H3Resolution
} from "../h3.ts"

export class GridCells {
  readonly resolution: H3Resolution
  private readonly cells: ReadonlySet<H3Cell>
  /** The cells' ancestors at each coarser resolution, filled in as needed. */
  private readonly ancestors = new Map<H3Resolution, Set<H3Cell>>()

  constructor(cells: Iterable<H3Cell>, resolution: H3Resolution) {
    this.cells = new Set(cells)
    this.resolution = resolution
  }

  /** Whether any of the cells is at or under this one, which is no finer than them. */
  within(cell: H3Cell): boolean {
    const resolution = getResolution(cell)
    if (resolution === this.resolution) return this.cells.has(cell)
    let set = this.ancestors.get(resolution)
    if (!set) {
      set = new Set([...this.cells].map((each) => cellToParent(each, resolution)))
      this.ancestors.set(resolution, set)
    }
    return set.has(cell)
  }

  /**
   * A coarse cell's mass shared by area over the cells beneath it, splitting
   * only those holding some of these, or coarser than `evenly`: the rest
   * stay whole, as listing every child of a continent-sized cell would be
   * millions.
   */
  share(cell: H3Cell, mass: number, visit: (cell: H3Cell, mass: number) => void, evenly?: H3Resolution): void {
    const resolution = getResolution(cell)
    const whole = evenly === undefined || resolution >= evenly
    if (resolution >= this.resolution || (whole && !this.within(cell))) return visit(cell, mass)
    const children = cellToChildren(cell, finerResolution(resolution))
    const areas = children.map((child) => cellArea(child))
    const total = areas.reduce((a, b) => a + b, 0)
    children.forEach((child, i) => this.share(child, (mass * areas[i]!) / total, visit, evenly))
  }
}
