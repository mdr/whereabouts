import {
  cellArea,
  cellEntries,
  cellToChildrenSize,
  cellToParent,
  getResolution,
  h3Resolution,
  type H3Cell,
  type H3Resolution
} from "../h3.ts"

/** Cells a paint upload may carry: clients compact to it, and the server refuses more. */
export const PAINT_CELL_BUDGET = 6000

/** The finest resolution among a record's cells. */
export const finestResolution = (cells: Record<H3Cell, number>): H3Resolution =>
  h3Resolution(cellEntries(cells).reduce((finest, [cell]) => Math.max(finest, getResolution(cell)), 0))

/** These cells' own level of them, grouped by parent. */
const siblingSets = (cells: Iterable<H3Cell>, resolution: H3Resolution): Map<H3Cell, H3Cell[]> => {
  const sets = new Map<H3Cell, H3Cell[]>()
  for (const cell of cells) {
    if (getResolution(cell) !== resolution) continue
    const parent = cellToParent(cell, h3Resolution(resolution - 1))
    const set = sets.get(parent)
    if (set) set.push(cell)
    else sets.set(parent, [cell])
  }
  return sets
}

/** Whole sets of siblings merged into their parents, level by level from the finest, until the budget is met. */
const mergeSiblings = (cells: Record<H3Cell, number>, budget: number): Record<H3Cell, number> => {
  if (Object.keys(cells).length <= budget) return cells
  const merged = new Map(cellEntries(cells))
  for (let level = finestResolution(cells); level > 0 && merged.size > budget; level--) {
    const resolution = h3Resolution(level)
    for (const [parent, children] of siblingSets(merged.keys(), resolution)) {
      if (children.length < cellToChildrenSize(parent, resolution)) continue
      let mass = 0
      for (const child of children) {
        mass += merged.get(child)! * cellArea(child)
        merged.delete(child)
      }
      merged.set(parent, (merged.get(parent) ?? 0) + mass / cellArea(parent))
    }
  }
  return Object.fromEntries(merged)
}

/**
 * Coarsen a sparse paint record until it fits the cell budget, conserving mass
 * (intensity x area). Complete sets of siblings merge into their parent first,
 * finest first, which keeps the edges of the paint fine; then whole levels do.
 * Scoring treats cells as patches, so a coarser representation of the same
 * mass scores almost identically.
 */
export const compactRecord = (cells: Record<H3Cell, number>, budget = PAINT_CELL_BUDGET): Record<H3Cell, number> => {
  let current = mergeSiblings(cells, budget)
  let count = Object.keys(current).length
  while (count > budget) {
    // Coarsen only the finest resolution present, one level at a time.
    const finest = finestResolution(current)
    if (finest === 0) break
    const next: Record<H3Cell, number> = {}
    const mass = new Map<H3Cell, number>()
    for (const [cell, intensity] of cellEntries(current)) {
      if (getResolution(cell) !== finest) {
        next[cell] = (next[cell] ?? 0) + intensity
        continue
      }
      const parent = cellToParent(cell, h3Resolution(finest - 1))
      mass.set(parent, (mass.get(parent) ?? 0) + intensity * cellArea(cell))
    }
    for (const [parent, parentMass] of mass) {
      next[parent] = (next[parent] ?? 0) + parentMass / cellArea(parent)
    }
    current = next
    count = Object.keys(current).length
  }
  return current
}
