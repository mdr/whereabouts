import { PaintLayer, cellSpacing } from "@whereabouts/shared/paint/paint"
import { resolutionForTolerance } from "@whereabouts/shared/scoring/scoring-grid"
import type { LatLon } from "@whereabouts/shared/geo"
import type { PaintSubmission } from "@whereabouts/shared/protocol/views"
import type { Km } from "@whereabouts/shared/units"

/** One even blob of paint, as a player's brush would lay it for a question of this tolerance. */
export const blobPaint = (tolerance: Km, at: LatLon, radius: Km): PaintSubmission => {
  const layer = new PaintLayer()
  layer.stamp(at, radius, 1, cellSpacing(resolutionForTolerance(tolerance)))
  return { cells: layer.toRecord(), floor: 0.05 }
}
