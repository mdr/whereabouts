// Builds land.json, the land mask the "Trim sea" button uses: every H3 cell
// at LAND_RESOLUTION (see src/paint/land.ts) that touches land, compacted. From Natural Earth's 1:10m land and minor islands (public
// domain): the 1:50m land misses atolls such as the Marshall Islands and
// Tonga, which have questions of their own.
//
// Usage: node scripts/build-land.ts [dir with ne_10m_land.geojson and ne_10m_minor_islands.geojson]
// Without a directory it downloads both from the Natural Earth repository.
// Takes about an hour and a half. Then run land-answers.ts.
//
// A painted cell is trimmed when its LAND_RESOLUTION cell is not in the mask. A
// cell touching land by a sliver is kept whole, so with cells about 7 km
// across, sea paint within roughly 7 km of land stays and the rest goes.
// There is no further margin, though a few point answers on a reef or islet
// lie outside it (land.test.ts lists them).
import { writeFileSync } from "node:fs"
import { compactCells, polygonToCellsExperimental, POLYGON_TO_CELLS_FLAGS } from "h3-js"
import { loadFeatures } from "./natural-earth.ts"
import { polygonsOf } from "./outline.ts"

const LAND_RESOLUTION = 6
const FILES = ["ne_10m_land", "ne_10m_minor_islands"]

const land = new Set<string>()
for (const name of FILES) {
  for (const feature of await loadFeatures(name, process.argv[2])) {
    for (const polygon of polygonsOf(feature.geometry)) {
      for (const cell of polygonToCellsExperimental(
        polygon,
        LAND_RESOLUTION,
        POLYGON_TO_CELLS_FLAGS.containmentOverlapping,
        true
      ))
        land.add(cell)
    }
  }
}
const cells = compactCells([...land]).sort()
const json = JSON.stringify({ resolution: LAND_RESOLUTION, cells })
writeFileSync(new URL("../land.json", import.meta.url), json + "\n")
console.log(`${land.size} land cells, ${cells.length} compacted: ${Math.round(json.length / 1024)} KB`)
