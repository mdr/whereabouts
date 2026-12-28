// The water mask's cells that sea and lake rounds paint, which must stay wet.
import { readFileSync } from "node:fs"
import { cellToChildren, cellToParent, polygonToCells, polygonToCellsExperimental, POLYGON_TO_CELLS_FLAGS } from "h3-js"
import { AnswerType, FeatureType } from "../src/questions.ts"
import { scoringResolution } from "../src/scoring/scoring-grid.ts"
import type { StoredPlace, Outlines } from "./write-catalogue.ts"

const json = <T>(file: string): T => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), "utf8")) as T
const outlines = json<Outlines>("outlines.json")
const places = json<StoredPlace[]>("places.json")

/**
 * Wet in every round. A sea round's paint is coarser than the mask, so trimLand judges each painted cell by its mask cells'
 * wet share: the cells the round paints (centres inside its outline, as regionCells) are wet throughout.
 */
export const seaRoundCells = (maskResolution: number): Set<string> => {
  const wet = new Set<string>()
  for (const place of places.filter((place) => place.feature === FeatureType.SEA)) {
    const { tolerance, outline } = place.area!
    const resolution = scoringResolution({ type: AnswerType.AREA, tolerance, polygons: outlines[outline]! })
    for (const polygon of outlines[outline]!)
      for (const cell of polygonToCells(polygon, resolution, true))
        for (const part of resolution <= maskResolution
          ? cellToChildren(cell, maskResolution)
          : [cellToParent(cell, maskResolution)])
          wet.add(part)
  }
  return wet
}

/** Wet in a lake round: every cell a lake round's outline touches. */
export const lakeRoundCells = (maskResolution: number): Set<string> =>
  new Set(
    places
      .filter((place) => place.feature === FeatureType.LAKE)
      .flatMap((place) => outlines[place.area!.outline]!)
      .flatMap((polygon) =>
        polygonToCellsExperimental(polygon, maskResolution, POLYGON_TO_CELLS_FLAGS.containmentOverlapping, true)
      )
  )
