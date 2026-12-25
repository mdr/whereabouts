// Takes every cell the sea rounds paint out of water.json's dry and lake
// cells, so "Trim land" never trims an answer. Run after a build that adds
// seas: the same result as build-water.ts, without its hour. A sea removed
// or made smaller needs build-water.ts.
//
// Usage: node --import amaro/transform scripts/water-seas.ts
import { readFileSync, writeFileSync } from "node:fs"
import { cellToChildren, cellToParent, getResolution } from "h3-js"
import { seaRoundCells } from "./sea-cells.ts"

interface WaterMaskData {
  resolution: number
  dry: string[]
  lakes: string[]
}

const file = new URL("../water.json", import.meta.url)
const data = JSON.parse(readFileSync(file, "utf8")) as WaterMaskData
const wet = seaRoundCells(data.resolution)

/** Compacted cells without the wet ones, still compacted: a cell holding one gives way to its other children. */
const without = (compacted: string[]): string[] => {
  const cells = new Set(compacted)
  for (const cell of wet) {
    let resolution = data.resolution
    while (resolution >= 0 && !cells.has(cellToParent(cell, resolution))) resolution--
    if (resolution < 0) continue
    for (; resolution < data.resolution; resolution++) {
      const holder = cellToParent(cell, resolution)
      cells.delete(holder)
      for (const child of cellToChildren(holder, getResolution(holder) + 1)) cells.add(child)
    }
    cells.delete(cell)
  }
  return [...cells].sort()
}

const out = { resolution: data.resolution, dry: without(data.dry), lakes: without(data.lakes) }
writeFileSync(file, JSON.stringify(out) + "\n")
console.log(
  `dry ${data.dry.length} -> ${out.dry.length}, lakes ${data.lakes.length} -> ${out.lakes.length} compacted cells`
)
