import { POINT_SCALE } from "../questions.ts"
import { describe, expect, it } from "vite-plus/test"
import {
  cellArea,
  cellToChildren,
  cellToLatLng,
  getRes0Cells,
  gridDisk,
  type H3Cell,
  h3Resolution,
  latLngToCell
} from "../h3.ts"
import outlinesJson from "../../outlines.json" with { type: "json" }
import { resolutionForTolerance } from "../scoring/scoring-grid.ts"
import { CATALOGUE, outlinesFrom } from "../catalogue/catalogue.ts"
import { AnswerType, QuestionType, promptOf, type PointAnswer } from "../questions.ts"
import {
  roundsOverlap,
  regionCells,
  regionFit,
  regionScoringResolution,
  scoreAnswer,
  scoreArea,
  scoredAnswer,
  SHAPE_WEIGHT,
  type Area
} from "./regions.ts"
import {
  DEFAULT_KERNEL,
  PASS_SCORE,
  buildDistribution,
  coarsenDistribution,
  scoreDistribution,
  type Distribution
} from "./scoring.ts"
import type { Points } from "../units.ts"

const OUTLINES = outlinesFrom(outlinesJson)
const COUNTRIES = CATALOGUE.filter(
  (question) => question.type === QuestionType.COUNTRY && question.answer.type === AnswerType.AREA
)

/** A question's area, its outline looked up. */
const byId = (id: string): Area => {
  const a = scoredAnswer(CATALOGUE.find((question) => question.id === id)!.answer, OUTLINES)
  if (a.type !== AnswerType.AREA) throw new Error(`${id} is not painted whole`)
  return a
}

/** A question's point answer. */
const pointOf = (wiki: string): PointAnswer => {
  const { answer } = CATALOGUE.find((question) => question.wiki === wiki)!
  if (answer.type !== AnswerType.POINT) throw new Error(`${wiki} is painted whole`)
  return answer
}

/** An even coat of paint over `cells`, with the usual 5% world floor. */
const coat = (cells: H3Cell[], floor = 0.05): Distribution =>
  buildDistribution(
    cells.map((cell) => {
      const [lat, lon] = cellToLatLng(cell)
      return { lat, lon, intensity: 1, area: cellArea(cell), h3: cell }
    }),
    floor
  )

/** Paint exactly the region's cells on its scoring grid. */
const paintRegion = (area: Area): Distribution => coat(regionCells(area, resolutionForTolerance(area.tolerance)))

describe("region questions", () => {
  it("are well formed", () => {
    for (const country of COUNTRIES) {
      const answer = byId(country.id)
      expect(promptOf(country)).toMatch(/^Paint the whole of /)
      expect(answer.tolerance).toBeGreaterThanOrEqual(10)
      expect(answer.tolerance).toBeLessThanOrEqual(500)
      expect(answer.polygons.length).toBeGreaterThan(0)
      for (const polygon of answer.polygons) {
        for (const ring of polygon) {
          expect(ring.length).toBeGreaterThanOrEqual(4)
          expect(ring[0]).toEqual(ring.at(-1))
        }
      }
      const cells = regionCells(answer, regionScoringResolution(answer.tolerance))
      // A small country spread over islands is a few cells, as its flag round is.
      const km2 = cells.reduce((sum, cell) => sum + cellArea(cell), 0)
      expect(cells.length, country.id).toBeGreaterThan(km2 < 10_000 ? 0 : 10)
    }
  })

  it("painting the country as it is scores close to 1000", () => {
    // A spread of shapes and sizes: big, small, long, in two parts, and
    // islands. All 150 take too long for CI; pnpm calibrate paints every one.
    const sample = [
      "germany-region",
      "canada-region",
      "indonesia-region",
      "chile-region",
      "norway-region",
      "malaysia-region",
      "the-gambia-region",
      "lebanon-region",
      "solomon-islands-region",
      "new-zealand-region"
    ]
    for (const id of sample) {
      const q = byId(id)
      const { score } = scoreArea(paintRegion(q), q)
      expect(score, id).toBeGreaterThan(985)
    }
  })

  it("ranks the right country above a neighbour above one of its size far away", () => {
    const germany = byId("germany-region")
    const exact = scoreArea(paintRegion(germany), germany).score
    const poland = scoreArea(paintRegion(byId("poland-region")), germany).score
    const japan = scoreArea(paintRegion(byId("japan-region")), germany).score
    // A far bigger country, painted thinly: spreading wrong paint thinly is still wrong.
    const brazil = scoreArea(paintRegion(byId("brazil-region")), germany).score
    expect(exact).toBeGreaterThan(poland)
    expect(poland).toBeGreaterThan(250) // a near miss still beats a pass
    expect(poland).toBeLessThan(800)
    expect(japan).toBeLessThan(250) // a confident wrong answer is worse than passing
    expect(brazil).toBeGreaterThan(japan)
    expect(brazil).toBeLessThan(500)
  })

  it("reports coverage and precision", () => {
    const germany = byId("germany-region")
    const exact = regionFit(paintRegion(germany), germany)
    expect(exact.coverage).toBeGreaterThan(0.95)
    expect(exact.precision).toBeGreaterThan(0.95)
    const poland = regionFit(paintRegion(byId("poland-region")), germany)
    expect(poland.precision).toBeLessThan(0.1)
    expect(poland.coverage).toBeLessThan(0.1)
    // Germany and Poland together: all of Germany covered, about half the paint on it.
    const both = regionFit(
      coat([
        ...regionCells(germany, resolutionForTolerance(germany.tolerance)),
        ...regionCells(byId("poland-region"), resolutionForTolerance(germany.tolerance))
      ]),
      germany
    )
    expect(both.coverage).toBeGreaterThan(0.95)
    expect(both.precision).toBeGreaterThan(0.4)
    expect(both.precision).toBeLessThan(0.6)
  })
})

describe("shape and nearness", () => {
  const germany = byId("germany-region")
  const resolution = resolutionForTolerance(germany.tolerance)
  const cells = regionCells(germany, resolution)
  const poland = regionCells(byId("poland-region"), resolution)
  const area = (cells: H3Cell[]): number => cells.reduce((sum, cell) => sum + cellArea(cell), 0)
  const score = (d: Distribution): Points => scoreArea(d, germany).score

  /** Each part's share of the paint, spread evenly over its cells. */
  const shares = (parts: [H3Cell[], number][], floor = 0.05): Distribution => {
    const density = new Map<H3Cell, number>()
    for (const [cells, share] of parts) {
      const d = share / area(cells)
      for (const cell of cells) density.set(cell, (density.get(cell) ?? 0) + d)
    }
    return buildDistribution(
      [...density].map(([cell, intensity]) => {
        const [lat, lon] = cellToLatLng(cell)
        return { lat, lon, intensity, area: cellArea(cell), h3: cell }
      }),
      floor
    )
  }
  /** Germany grown ring by ring until it covers `times` its area. */
  const grown = (times: number): H3Cell[] => {
    const set = new Set(cells)
    let frontier = cells
    while (area([...set]) < times * area(cells)) {
      const next: H3Cell[] = []
      for (const cell of frontier) {
        for (const neighbour of gridDisk(cell, 1)) {
          if (set.has(neighbour)) continue
          next.push(neighbour)
          set.add(neighbour)
        }
      }
      frontier = next
    }
    return [...set]
  }

  it("scores the same miss alike whatever the country's size", () => {
    const missNorth = (id: string): Points => {
      const country = byId(id)
      const north = Math.max(...country.polygons.flat(2).map(([, lat]) => lat))
      const [lon] = country.polygons.flat(2).find(([, lat]) => lat === north)!
      return scoreArea(coat([latLngToCell(north + 500 / 111.2, lon, h3Resolution(4))]), country).score
    }
    expect(Math.abs(missNorth("brunei-region") - missNorth("china-region"))).toBeLessThan(10)
  })

  it("adds the two up: SHAPE_WEIGHT of shape, the rest nearness", () => {
    const s = scoreArea(coat(poland), germany)
    expect(s.score).toBeCloseTo(SHAPE_WEIGHT * s.shape + (1 - SHAPE_WEIGHT) * s.nearness, 9)
  })

  // Shape is 1000 - 500 (A sum (p - q)^2 / a + 2 m^2), with q = a / A on each
  // of the country's cells and m the paint off it: exact for even coats.
  describe("shape, worked by hand", () => {
    const japan = regionCells(byId("japan-region"), resolution)
    const shape = (d: Distribution): Points => scoreArea(d, germany).shape

    it("an exact coat loses only the floor's square: 1000 - 500 f^2", () => {
      expect(shape(coat(cells, 0))).toBeCloseTo(1000, 6)
      expect(shape(coat(cells, 0.05))).toBeCloseTo(998.75, 6)
    })

    it("paint all off the country pays for the empty country and twice its own square: 1000 - 500 (1 + 2 m^2)", () => {
      expect(shape(coat(japan, 0.5))).toBeCloseTo(250, 6)
      expect(shape(coat(japan, 0))).toBe(0)
    })

    it("half on and half off: 1000 - 500 (1/4 + 2/4)", () => {
      expect(
        shape(
          shares(
            [
              [cells, 0.5],
              [japan, 0.5]
            ],
            0
          )
        )
      ).toBeCloseTo(625, 6)
    })
  })

  it("spilling half the paint just past the border scores about 850", () => {
    const s = score(coat(grown(2)))
    expect(s).toBeGreaterThan(800)
    expect(s).toBeLessThan(890)
  })

  it("covering half the country scores about 750", () => {
    const s = score(coat(cells.filter((cell) => cellToLatLng(cell)[1] < germany.centre.lon)))
    expect(s).toBeGreaterThan(710)
    expect(s).toBeLessThan(830)
  })

  it("half on the country and half on a far one scores more than half marks", () => {
    const s = score(
      shares([
        [cells, 0.5],
        [regionCells(byId("japan-region"), resolution), 0.5]
      ])
    )
    expect(s).toBeGreaterThan(500)
    expect(s).toBeLessThan(620)
  })

  it("a neighbour scores about 400, and a hedge with it more the more paint is on the country", () => {
    const only = score(coat(poland))
    expect(only).toBeGreaterThan(350)
    expect(only).toBeLessThan(450)
    const hedges = [0.2, 0.5, 0.8].map((weight) =>
      score(
        shares([
          [cells, weight],
          [poland, 1 - weight]
        ])
      )
    )
    expect(hedges[0]).toBeGreaterThan(only)
    expect(hedges[0]).toBeLessThan(620)
    expect(hedges[1]).toBeGreaterThan(hedges[0]! + 150)
    expect(hedges[2]).toBeGreaterThan(hedges[1]! + 100)
    expect(hedges[2]).toBeGreaterThan(900)
  })

  it("a faint wash around the country costs more the heavier it is", () => {
    const inside = new Set(cells)
    const ring = grown(4).filter((cell) => !inside.has(cell))
    const washed = (x: number): Points =>
      score(
        shares([
          [cells, area(cells)],
          [ring, x * area(ring)]
        ])
      )
    expect(washed(0.1)).toBeGreaterThan(920)
    expect(washed(0.5)).toBeGreaterThan(700)
    expect(washed(0.5)).toBeLessThan(washed(0.1) - 120)
  })

  it("wrong paint spread thinly does not pass for vagueness", () => {
    // A faint blob eight times Germany's area, centred in North America.
    const blob = gridDisk(latLngToCell(40, -100, h3Resolution(resolution - 1)), 22)
    expect(area(blob)).toBeGreaterThan(6 * area(cells))
    expect(score(coat(blob))).toBeLessThan(250)
    // The whole world painted evenly: nearly all of it is far away.
    const world = getRes0Cells().flatMap((cell) => cellToChildren(cell, h3Resolution(2)))
    const w = score(coat(world))
    expect(w).toBeLessThan(50)
  })

  it("uneven brushing costs little", () => {
    // A band through the middle third, painted twice.
    const lats = cells.map((cell) => cellToLatLng(cell)[0]).sort((a, b) => a - b)
    const low = lats[Math.floor(lats.length / 3)]!
    const high = lats[Math.floor((2 * lats.length) / 3)]!
    const band = cells.filter((cell) => cellToLatLng(cell)[0] >= low && cellToLatLng(cell)[0] < high)
    expect(
      score(
        shares([
          [cells, area(cells)],
          [band, area(band)]
        ])
      )
    ).toBeGreaterThan(950)
    // A bright middle fading to half density at the edges.
    const R = Math.sqrt(area(cells) / Math.PI)
    const uneven = buildDistribution(
      cells.map((cell) => {
        const [lat, lon] = cellToLatLng(cell)
        const km =
          Math.hypot(lat - germany.centre.lat, (lon - germany.centre.lon) * Math.cos((lat * Math.PI) / 180)) * 111
        return { lat, lon, intensity: Math.max(0.5, 1.5 - km / R), area: cellArea(cell), h3: cell }
      }),
      0.05
    )
    expect(score(uneven)).toBeGreaterThan(950)
  })
})

describe("coarsenDistribution", () => {
  it("keeps the mass and barely moves a point question's score", () => {
    const answer = { lat: 48.8584, lon: 2.2945 }
    const d = coat(regionCells(byId("france-region"), h3Resolution(5)))
    const coarse = coarsenDistribution(d, h3Resolution(4))
    const mass = (distribution: typeof d): number =>
      distribution.points.reduce((sum, p) => sum + p.p, 0) + distribution.floor
    expect(mass(coarse)).toBeCloseTo(1, 9)
    expect(coarse.points.length).toBeLessThan(d.points.length / 4)
    for (const tolerance of [60, 150]) {
      const diff = Math.abs(
        scoreDistribution(coarse, answer, tolerance).score - scoreDistribution(d, answer, tolerance).score
      )
      expect(diff).toBeLessThan(5)
    }
  })
})

describe("roundsOverlap", () => {
  const gaborone = pointOf("Gaborone")
  const paris = pointOf("Paris")

  it("finds a place inside a country, and not one far away", () => {
    expect(roundsOverlap(gaborone, byId("botswana-region"))).toBe(true)
    expect(roundsOverlap(byId("botswana-region"), gaborone)).toBe(true)
    expect(roundsOverlap(paris, byId("botswana-region"))).toBe(false)
  })

  it("finds two places within 50 km of each other, and not two farther apart", () => {
    const apart = (degrees: number): PointAnswer => ({ ...paris, at: { ...paris.at, lat: paris.at.lat + degrees } })
    expect(roundsOverlap(paris, apart(0.3))).toBe(true)
    expect(roundsOverlap(paris, apart(0.6))).toBe(false)
  })

  it("finds an island inside a country, but not neighbouring countries", () => {
    const honshu = byId(CATALOGUE.find((question) => question.label === "Honshu")!.id)
    expect(roundsOverlap(honshu, byId("japan-region"))).toBe(true)
    expect(roundsOverlap(byId("france-region"), byId("germany-region"))).toBe(false)
  })
})

describe("a continent-sized cell over a small answer", () => {
  const lake = byId("lake-great-salt-lake")
  const { lat, lon } = lake.centre
  const over = (resolution: number): H3Cell => latLngToCell(lat, lon, h3Resolution(resolution))

  // Listing a cell's children at the lake's resolution would be millions of them: seconds, and hundreds of MB.
  it("is shared among the cells under it, not split into millions", { timeout: 2000 }, () => {
    for (const resolution of [0, 1]) {
      const { shape } = scoreArea(coat([over(resolution)]), lake)
      expect(regionFit(coat([over(resolution)]), lake).precision).toBeLessThan(0.01)
      expect(shape).toBeGreaterThanOrEqual(0)
    }
  })

  it("scores as all its children would", () => {
    const coarse = over(4)
    const whole = scoreArea(coat([coarse]), lake)
    const split = scoreArea(coat(cellToChildren(coarse, resolutionForTolerance(lake.tolerance))), lake)
    expect(whole.shape).toBeCloseTo(split.shape, 1)
    expect(regionFit(coat([coarse]), lake).precision).toBeCloseTo(
      regionFit(coat(cellToChildren(coarse, resolutionForTolerance(lake.tolerance))), lake).precision,
      3
    )
  })
})

describe("scoreAnswer", () => {
  it("scores a region by its shape and nearness, a point by its kernel, and nothing painted as a pass", () => {
    const germany = byId("germany-region")
    const painted = paintRegion(germany)
    const region = scoreArea(painted, germany)
    expect(scoreAnswer(painted, germany, DEFAULT_KERNEL)).toEqual({
      score: region.score,
      parts: { type: AnswerType.AREA, shape: region.shape, nearness: region.nearness }
    })

    const place = pointOf("Paris")
    const point = scoreDistribution(painted, place.at, POINT_SCALE, DEFAULT_KERNEL)
    expect(scoreAnswer(painted, place, DEFAULT_KERNEL)).toEqual({
      score: point.score,
      parts: { type: AnswerType.POINT, A: point.A, B: point.B }
    })

    const pass = { score: PASS_SCORE.score, parts: { type: AnswerType.POINT, A: PASS_SCORE.A, B: PASS_SCORE.B } }
    expect(scoreAnswer(undefined, place, DEFAULT_KERNEL)).toEqual(pass)
    expect(scoreAnswer(undefined, germany, DEFAULT_KERNEL)).toEqual(pass)
  })
})

describe("disputed land", () => {
  const india = byId("india-region")
  const resolution = resolutionForTolerance(india.tolerance)
  const indiaCells = regionCells(india, resolution)
  const disputedCells = regionCells({ ...india, polygons: india.disputedPolygons! }, resolution)

  it("is cut out of the outline", () => {
    const outline = new Set(indiaCells)
    expect(disputedCells.length).toBeGreaterThan(0)
    expect(disputedCells.some((cell) => outline.has(cell))).toBe(false)
  })

  it("adds nothing and costs nothing when painted too", () => {
    const alone = scoreAnswer(coat(indiaCells), india, DEFAULT_KERNEL).score
    const withDisputed = scoreAnswer(coat([...indiaCells, ...disputedCells]), india, DEFAULT_KERNEL).score
    expect(withDisputed).toBeCloseTo(alone, 6)
  })

  it("painted alone, scores as a pass", () => {
    expect(scoreAnswer(coat(disputedCells), india, DEFAULT_KERNEL).score).toBe(PASS_SCORE.score)
  })

  it("is not on the fit either", () => {
    expect(regionFit(coat([...indiaCells, ...disputedCells]), india).precision).toBeCloseTo(1, 6)
  })
})
