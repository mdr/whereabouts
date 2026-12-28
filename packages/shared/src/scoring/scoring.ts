/**
 * Gaussian-kernel proper scoring rule for painted geographic distributions.
 * Shown here with a single Gaussian; games score with DEFAULT_KERNEL, a
 * mixture of Gaussians at r, 4r and 16r (see Kernel).
 *
 *   k(a,b) = 2^-(d(a,b)/r)^2        d = chord distance on the Earth sphere, km
 *   A = sum_i p_i k(x_i, y)
 *   B = sum_i sum_j p_i p_j k(x_i, x_j)
 *   score = 500 (1 + 2A - B)
 *
 * The distribution may include a "uniform floor": a fraction `floor` of the
 * mass spread evenly over the whole sphere. Its kernel integrals have a closed
 * form (see uniformKernelMean), so it costs nothing to evaluate.
 */
import {
  cellArea,
  cellToChildren,
  cellToLatLng,
  cellToParent,
  finerResolution,
  getResolution,
  type H3Cell,
  type H3Resolution
} from "../h3.ts"
import { CUTOFF_WIDTHS, kernelFromSq, pairSum, patchWidthSq } from "./kernel-sums.ts"
import { z } from "zod"
import { EARTH_RADIUS, chordDistanceSq, toXyz, type LatLon, type Xyz } from "../geo.ts"
import type { Degrees, Km, Points, SquareKm } from "../units.ts"

const LN2 = Math.LN2

/**
 * A kernel is a positive mixture of Gaussians. Each component has width
 * `scale * tolerance`; weights sum to 1. A single Gaussian is scales [1].
 * Any positive mixture of Gaussians is still positive definite, so the scoring
 * rule stays proper and bounded for every kernel here.
 */
export interface Kernel {
  id: string
  label: string
  scales: number[]
  weights: number[]
}

/** The kernels a game or practice may score with. */
export enum KernelId {
  SINGLE = "SINGLE",
  MULTI_EQUAL = "MULTI_EQUAL",
  MULTI_WEIGHTED = "MULTI_WEIGHTED"
}
export const KernelIdSchema = z.enum(KernelId)
export type ChoosableKernel = Kernel & { id: KernelId }

export const SINGLE_KERNEL: ChoosableKernel = {
  id: KernelId.SINGLE,
  label: "Single Gaussian (r)",
  scales: [1],
  weights: [1]
}

export const KERNELS: ChoosableKernel[] = [
  SINGLE_KERNEL,
  { id: KernelId.MULTI_EQUAL, label: "Mixture r, 4r, 16r (equal)", scales: [1, 4, 16], weights: [1 / 3, 1 / 3, 1 / 3] },
  {
    id: KernelId.MULTI_WEIGHTED,
    label: "Mixture r, 4r, 16r (0.5 / 0.3 / 0.2)",
    scales: [1, 4, 16],
    weights: [0.5, 0.3, 0.2]
  }
]

/** The kernel games and practice score with; the others are for comparison in the dev drawer. */
export const DEFAULT_KERNEL: ChoosableKernel = KERNELS[1]!

export const kernelById = (id: KernelId): ChoosableKernel => KERNELS.find((choice) => choice.id === id)!

export interface WeightedPoint {
  xyz: Xyz
  /** Probability mass. The painted points' masses plus `floor` must sum to 1. */
  p: number
  /**
   * Spatial variance per axis of the patch this mass is spread over
   * (0 or absent for a point mass). A painted cell is a patch, not a point:
   * treating it as a Gaussian blob of matching second moment makes the score
   * independent of the resolution it was painted at. See patchGaussFromSq.
   */
  s2?: SquareKm
  /** H3 index of the cell, when the mass is a painted cell; lets A refine it. */
  cell?: H3Cell
}

/**
 * Per-axis variance of a regular hexagon of area A: (5/24) R² with
 * R² = 2A / (3√3). A disc of the same area gives A / 4π; the two agree to 1%.
 */
const HEX_VARIANCE_PER_AREA = 5 / (36 * Math.sqrt(3))

export interface Distribution {
  points: WeightedPoint[]
  /** Fraction of total mass spread uniformly over the sphere, in [0, 1]. */
  floor: number
}

export interface ScoreBreakdown {
  score: Points
  A: number
  B: number
}

export const kernel = (distance: Km, tolerance: Km, k: Kernel = DEFAULT_KERNEL): number =>
  kernelFromSq(distance * distance, tolerance, k)

/**
 * Mean of k(x, y) over x uniformly distributed on the sphere. Independent of y.
 * Also equals the double integral of k over two independent uniform points.
 *
 * With t = 1 - cos(theta) and a = 2 R^2 ln2 / r^2, k = exp(-a t) and the
 * uniform measure in t is dt/2 on [0, 2], giving (1 - e^{-2a}) / (2a).
 */
export const uniformKernelMean = (tolerance: Km, k: Kernel = DEFAULT_KERNEL): number => {
  let sum = 0
  for (let i = 0; i < k.scales.length; i++) {
    sum += k.weights[i]! * gaussUniformMean(k.scales[i]! * tolerance)
  }
  return sum
}

const gaussUniformMean = (width: Km): number => {
  const a = (2 * EARTH_RADIUS * EARTH_RADIUS * LN2) / (width * width)
  return (1 - Math.exp(-2 * a)) / (2 * a)
}

/**
 * A Gaussian patch stands in well for a hexagon only when the kernel is not
 * much narrower than the cell: a narrow kernel sees the patch's peaked centre
 * and thin edges rather than the hexagon's flat top. Cells whose spread
 * exceeds this fraction of the tolerance are split into children for the A
 * term, but only where they can matter: within the kernel's reach of the
 * answer. Far cells contribute nothing either way. B is far less sensitive
 * (a Gaussian and a hexagon of equal area have the same self-overlap to 1%),
 * so it uses the patch form throughout.
 */
const REFINE_ABOVE = 0.4

/** A(y) = expected similarity to the answer y. */
export const similarityToAnswer = (
  painted: Distribution,
  answer: Xyz,
  tolerance: Km,
  k: Kernel = DEFAULT_KERNEL
): number => {
  let A = 0
  const widest = tolerance * Math.max(...k.scales)
  for (const point of painted.points) {
    A += patchSimilarity(point, answer, tolerance, widest, k)
  }
  A += painted.floor * uniformKernelMean(tolerance, k)
  return A
}

const patchSimilarity = (point: WeightedPoint, answer: Xyz, tolerance: Km, widest: Km, k: Kernel): number => {
  const s2 = point.s2 ?? 0
  const dSq = chordDistanceSq(point.xyz, answer)
  if (!point.cell || s2 <= (REFINE_ABOVE * tolerance) ** 2) return point.p * kernelFromSq(dSq, tolerance, k, s2)
  // Circumradius from the variance (R² = 24 s² / 5), then the reach of the widest component.
  const R = Math.sqrt(4.8 * s2)
  const reach = CUTOFF_WIDTHS * Math.sqrt(patchWidthSq(widest, s2))
  if (Math.sqrt(dSq) - R > reach) return point.p * kernelFromSq(dSq, tolerance, k, s2)
  const resolution = getResolution(point.cell)
  if (resolution >= 15) return point.p * kernelFromSq(dSq, tolerance, k, s2)
  const children = cellToChildren(point.cell, finerResolution(resolution))
  const areas = children.map((child) => cellArea(child))
  const total = areas.reduce((sum, area) => sum + area, 0)
  let A = 0
  for (let i = 0; i < children.length; i++) {
    const [lat, lon] = cellToLatLng(children[i]!)
    const child: WeightedPoint = {
      xyz: toXyz({ lat, lon }),
      p: (point.p * areas[i]!) / total,
      s2: HEX_VARIANCE_PER_AREA * areas[i]!,
      cell: children[i]!
    }
    A += patchSimilarity(child, answer, tolerance, widest, k)
  }
  return A
}

/** B = expected self-similarity of the distribution. Does not depend on the answer. */
export const selfSimilarity = (
  painted: Distribution,
  tolerance: Km,
  exact = false,
  k: Kernel = DEFAULT_KERNEL
): number => {
  const K = uniformKernelMean(tolerance, k)
  const paintedMass = 1 - painted.floor
  let B = pairSum(painted.points, tolerance, exact, k)
  // Cross terms between painted mass and the uniform floor, and floor with itself.
  B += 2 * painted.floor * paintedMass * K
  B += painted.floor * painted.floor * K
  return B
}

export const scoreFromParts = (A: number, B: number): Points => 500 * (1 + 2 * A - B)

/**
 * What a pass scores: Done with nothing painted, or a blank map when the clock
 * runs out. Half the ~500 that spreading paint evenly over the world earns, so
 * even the vaguest honest guess beats passing, yet far above the ~0 of a
 * confident guess in the wrong place. Reported as A = 0, B = 0.5 so the parts
 * still add up to the score.
 */
export const PASS_SCORE: ScoreBreakdown = { score: 250, A: 0, B: 0.5 }

export const scoreDistribution = (
  painted: Distribution,
  answer: LatLon,
  tolerance: Km,
  k: Kernel = DEFAULT_KERNEL,
  exact = false
): ScoreBreakdown => {
  const A = similarityToAnswer(painted, toXyz(answer), tolerance, k)
  const B = selfSimilarity(painted, tolerance, exact, k)
  return { score: scoreFromParts(A, B), A, B }
}

/**
 * Merge painted cells finer than `resolution` into their parents at `resolution`, keeping
 * their mass; coarser cells are left alone. Cells are scored as patches, so
 * this changes scores only slightly while cutting the work sharply.
 */
export const coarsenDistribution = (painted: Distribution, resolution: H3Resolution): Distribution => {
  const merged = new Map<H3Cell, number>()
  const points: WeightedPoint[] = []
  for (const point of painted.points) {
    if (!point.cell || getResolution(point.cell) <= resolution) points.push(point)
    else {
      const parent = cellToParent(point.cell, resolution)
      merged.set(parent, (merged.get(parent) ?? 0) + point.p)
    }
  }
  for (const [cell, mass] of merged) points.push(cellPoint(cell, mass))
  return { points, floor: painted.floor }
}

/** A painted cell's mass, as a patch over the cell. */
export const cellPoint = (cell: H3Cell, p: number): WeightedPoint => {
  const [lat, lon] = cellToLatLng(cell)
  return { xyz: toXyz({ lat, lon }), p, s2: HEX_VARIANCE_PER_AREA * cellArea(cell), cell }
}

/**
 * Build a normalised Distribution from raw painted cells.
 * `intensity` is paint density; `area` is the cell's real area, so mass is
 * proportional to intensity x area. `floor` is the requested uniform fraction.
 */
export const buildDistribution = (
  cells: Iterable<{ lat: Degrees; lon: Degrees; intensity: number; area: SquareKm; h3?: H3Cell }>,
  floor: number
): Distribution => {
  const raw: { xyz: Xyz; weight: number; s2: SquareKm; cell?: H3Cell }[] = []
  let total = 0
  for (const cell of cells) {
    if (cell.intensity <= 0) continue
    const weight = cell.intensity * cell.area
    total += weight
    raw.push({ xyz: toXyz(cell), weight, s2: HEX_VARIANCE_PER_AREA * cell.area, cell: cell.h3 })
  }
  if (raw.length === 0) {
    // Nothing painted: everything is floor, regardless of the slider.
    return { points: [], floor: 1 }
  }
  const clampedFloor = Math.min(1, Math.max(0, floor))
  const painted = 1 - clampedFloor
  return {
    points: raw.map((entry) => ({
      xyz: entry.xyz,
      p: (painted * entry.weight) / total,
      s2: entry.s2,
      cell: entry.cell
    })),
    floor: clampedFloor
  }
}
