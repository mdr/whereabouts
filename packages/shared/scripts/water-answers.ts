// Takes every cell the sea and lake rounds paint out of water.json's dry
// cells, so "Trim land" never trims an answer. Run after a build that adds
// seas or lakes: the same result as build-water.ts, without its hour. One
// removed or made smaller needs build-water.ts.
//
// Usage: node --import amaro/transform scripts/water-answers.ts
import { readFileSync, writeFileSync } from "node:fs"
import { cellToChildren, cellToParent, compactCells, uncompactCells } from "h3-js"
import { lakeRoundCells, seaRoundCells } from "./water-cells.ts"

interface WaterMaskData {
  resolution: number
  dry: string[]
  lakes: string[]
}

const file = new URL("../water.json", import.meta.url)
const data = JSON.parse(readFileSync(file, "utf8")) as WaterMaskData

/** Take the wet cells out of compacted ones, which stay compacted, and return those that were there. */
const takeOut = (compacted: Set<string>, wet: Iterable<string>): string[] => {
  const taken: string[] = []
  for (const cell of wet) {
    let resolution = data.resolution
    while (resolution >= 0 && !compacted.has(cellToParent(cell, resolution))) resolution--
    if (resolution < 0) continue
    // A coarser cell holding this one gives way to its other children.
    for (; resolution < data.resolution; resolution++) {
      const holder = cellToParent(cell, resolution)
      compacted.delete(holder)
      for (const child of cellToChildren(holder, resolution + 1)) compacted.add(child)
    }
    compacted.delete(cell)
    taken.push(cell)
  }
  return taken
}

const dry = new Set(data.dry)
const seas = seaRoundCells(data.resolution)
takeOut(dry, seas)
const newLakes = takeOut(dry, lakeRoundCells(data.resolution))
const lakes = [...uncompactCells(data.lakes, data.resolution), ...newLakes].filter((cell) => !seas.has(cell))

const out = { resolution: data.resolution, dry: [...dry].sort(), lakes: compactCells(lakes).sort() }
writeFileSync(file, JSON.stringify(out) + "\n")
console.log(
  `dry ${data.dry.length} -> ${out.dry.length}, lakes ${data.lakes.length} -> ${out.lakes.length} compacted cells`
)
