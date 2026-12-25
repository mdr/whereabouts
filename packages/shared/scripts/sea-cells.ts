// The water mask's cells that sea rounds paint: wet in every round.
import { readFileSync } from "node:fs"
import { cellToChildren, cellToParent, polygonToCells } from "h3-js"
import { FeatureType } from "../src/questions.ts"
import { resolutionForTolerance } from "../src/paint/paint.ts"
import type { StoredPlace, Outlines } from "./write-catalogue.ts"

const json = <T>(file: string): T => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), "utf8")) as T
export const outlines = json<Outlines>("outlines.json")
export const places = json<StoredPlace[]>("places.json")

/**
 * A sea round's paint is coarser than the mask, so trimLand judges each painted cell by its mask cells'
 * wet share: the cells the round paints (centres inside its outline, as regionCells) are wet throughout.
 */
export const seaRoundCells = (maskResolution: number): Set<string> => {
  const wet = new Set<string>()
  for (const place of places.filter((place) => place.feature === FeatureType.SEA)) {
    const resolution = resolutionForTolerance(place.area!.tolerance)
    for (const polygon of outlines[place.area!.outline]!)
      for (const cell of polygonToCells(polygon, resolution, true))
        for (const part of resolution <= maskResolution
          ? cellToChildren(cell, maskResolution)
          : [cellToParent(cell, maskResolution)])
          wet.add(part)
  }
  return wet
}
