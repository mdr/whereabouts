// Adds to land.json every cell of a painted land answer that the mask misses,
// so "Trim sea" never trims an answer: a 1:50m outline can take in a little
// sea (Brunei Bay) that the 1:10m land leaves out. Run after build-land.ts,
// and after a build that changes outlines (land.test.ts says when).
//
// Usage: node --import amaro/transform scripts/land-answers.ts
import { readFileSync, writeFileSync } from "node:fs"
import { cellToCenterChild, cellToParent, getResolution } from "h3-js"
import { CATALOGUE, outlinesFrom } from "../src/catalogue/catalogue.ts"
import { LandMask, type LandMaskData } from "../src/paint/land.ts"
import { AnswerType, Surface } from "../src/questions.ts"
import { regionCells, regionScoringResolution, scoredAnswer } from "../src/scoring/regions.ts"

const file = new URL("../land.json", import.meta.url)
const data = JSON.parse(readFileSync(file, "utf8")) as LandMaskData
const outlines = outlinesFrom(JSON.parse(readFileSync(new URL("../outlines.json", import.meta.url), "utf8")))
const mask = new LandMask(data)

const added = new Set<string>()
for (const question of CATALOGUE) {
  if (question.answer.type !== AnswerType.AREA || question.answer.surface !== Surface.LAND) continue
  const area = scoredAnswer(question.answer, outlines)
  if (area.type !== AnswerType.AREA) continue
  for (const cell of regionCells(area, regionScoringResolution(area.tolerance)))
    if (!mask.nearLand(cell))
      added.add(
        getResolution(cell) >= data.resolution
          ? cellToParent(cell, data.resolution)
          : cellToCenterChild(cell, data.resolution)
      )
}

const cells = [...new Set([...data.cells, ...added])].sort()
writeFileSync(file, JSON.stringify({ resolution: data.resolution, cells }) + "\n")
console.log(`added ${added.size} answer cells: ${[...added].join(", ") || "none"}`)
