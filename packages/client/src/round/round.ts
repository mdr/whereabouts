/**
 * What a round does with the map the same way in practice and in a game:
 * starting it, its detail, the Fill tool, the hint's band, and showing and
 * framing the answer at the reveal.
 */
import { answerScale } from "@whereabouts/shared/questions"
import { useEffect, useLayoutEffect } from "preact/hooks"
import type { HintBand } from "@whereabouts/shared/hints"
import type { Box, LatLon } from "@whereabouts/shared/geo"
import { outlineId, type CommonsFile, type OutlineId, type WikiTitle } from "@whereabouts/shared/ids"
import type { MapDetail } from "@whereabouts/shared/protocol/config"
import { outlineOf, type QuestionView } from "@whereabouts/shared/protocol/views"
import { FeatureType, QuestionType, type PartOf } from "@whereabouts/shared/questions"
import { FEATURE_TYPE_DISPLAY_INFO } from "../question-types"
import type { DetailLayers } from "../map/detail-layers"
import type { GameMap } from "../map/map"
import type { MapCamera } from "../map/map-camera"
import { RevealDetail, showsBorders } from "../map/shown-detail"
import type { PaintController } from "../paint/paint-controller"
import { useFillTool } from "../paint/fill-tool"
import { FillType } from "../paint/fill-target"
import { startOnPan } from "../settings/settings"
import { Tool } from "../paint/tool"
import { RevealedShapeType, type RevealedShape } from "./revealed-shape"
import { sound } from "../sound/sound"

/** The answer as the reveal shows it. */
export interface RevealedAnswer {
  label: string
  wiki: WikiTitle
  answer: LatLon
  shape: RevealedShape
  /** The answer's photo, on a round that showed none while guessing. */
  photo?: CommonsFile
  partOf?: PartOf
}

/** What a round needs of the paint and its map. */
export type RoundPaint = Pick<PaintController, "reset" | "tool" | "useFiller" | "offerFill"> & {
  gameMap: Pick<GameMap, "clearReveal" | "setHint"> & {
    detail: Pick<DetailLayers, "setDetail" | "setStateReveal">
    camera: Pick<MapCamera, "resetView">
  }
}

export const useRoundMap = (
  paint: RoundPaint,
  {
    round,
    painting,
    question,
    detail,
    reveal,
    hint,
    start
  }: {
    /** Changes with each new round. */
    round: unknown
    /** The round is being painted: when it turns true, the map starts afresh. */
    painting: boolean
    question: QuestionView | undefined
    /** The map detail chosen for painting. */
    detail: MapDetail
    reveal: boolean
    hint: HintBand | undefined
    /** The screen's own start of a round, just after the paint is reset. */
    start?: () => void
  }
): void => {
  // A layout effect, to come before the dev drawer marks the answer: children's effects run before this hook's.
  useLayoutEffect(() => {
    if (painting) paint.gameMap.clearReveal()
  }, [round, painting, paint])

  useEffect(() => {
    if (!painting || !question) return
    paint.reset(question.answer)
    start?.()
    paint.gameMap.camera.resetView(startRegion(question))
    paint.tool.value = startOnPan.value ? Tool.PAN : Tool.PAINT
    // oxlint-disable-next-line react/exhaustive-deps -- A round starts afresh once, not whenever the question or paint objects are rebuilt.
  }, [round, painting])

  // The Fill tool, on through the reveal, so a run of such rounds keeps the tool chosen.
  useFillTool(paint, question && fillTypeFor(question, detail))

  // The reveal shows everything, since borders, place names, rivers and
  // relief help make sense of the answer.
  const stateRound = question?.type === QuestionType.STATE
  useEffect(() => {
    paint.gameMap.detail.setDetail(reveal ? RevealDetail.REVEAL : detail)
    paint.gameMap.detail.setStateReveal(reveal && stateRound)
  }, [reveal, detail, stateRound, paint])

  useEffect(() => {
    paint.gameMap.setHint(hint)
    return () => paint.gameMap.setHint(undefined)
    // oxlint-disable-next-line react/exhaustive-deps -- Keyed on the hint's fields; the object is rebuilt on every update.
  }, [hint?.axis, hint?.from, hint?.to, paint])
}

/** The lower 48 states, with some of Canada and Mexico round them. */
export const CONTIGUOUS_STATES: Box = [-135, 15, -55, 58]
/** All fifty states, from Hawaii to Maine and Alaska's north coast; the Aleutians run on past this. */
export const UNITED_STATES: Box = [-168, 18, -66, 72]
/** States outside the lower 48, whose rounds start on all fifty. */
const OUTLYING_STATES: ReadonlySet<OutlineId> = new Set(["state-alaska", "state-hawaii"].map(outlineId))

/** Where a round's map starts, if not the whole world: a state round on the United States. */
const startRegion = (question: QuestionView): Box | undefined => {
  if (question.type !== QuestionType.STATE) return undefined
  const outline = outlineOf(question.answer)
  return outline && OUTLYING_STATES.has(outline) ? UNITED_STATES : CONTIGUOUS_STATES
}

/** What the Fill tool fills: a country on a map that shows borders, or an island on an island round. */
const fillTypeFor = (question: QuestionView, detail: MapDetail): FillType | undefined => {
  if (question.type === QuestionType.FEATURE)
    return question.feature === FeatureType.ISLAND ? FillType.ISLAND : undefined
  if (question.type === QuestionType.COUNTRY || question.type === QuestionType.FLAG)
    return showsBorders(detail) ? FillType.COUNTRY : undefined
  return undefined
}

/** What an area round asks to cover: "country", "island", "state"… */
export const areaNoun = (question: QuestionView): string => {
  if (question.type === QuestionType.FEATURE) return FEATURE_TYPE_DISPLAY_INFO[question.feature].noun
  if (question.type === QuestionType.STATE) return "state"
  return question.type === QuestionType.PART_OF_COUNTRY ? "place" : "country"
}

/** Whether Done now is a pass (nothing painted), clucking if so. */
export const announcePass = (paint: Pick<PaintController, "layer">): boolean => {
  const pass = paint.layer.isEmpty
  if (pass) sound.play("chicken")
  return pass
}

export const showAnswer = (
  gameMap: Pick<GameMap, "showReveal" | "showRegionReveal" | "clearReveal">,
  { answer, shape }: RevealedAnswer
): void => {
  if (shape.type === RevealedShapeType.POINT) gameMap.showReveal(answer)
  else if (shape.outline) gameMap.showRegionReveal(shape.outline, shape.disputed)
  else gameMap.clearReveal()
}

/** Frame the answer and the paint shown together, wherever the paint went. */
export const frameReveal = (
  camera: Pick<MapCamera, "fitAnswerAndPaint" | "fitRegionAndPaint">,
  question: QuestionView,
  revealed: RevealedAnswer,
  paint: GeoJSON.FeatureCollection
): void => {
  if (revealed.shape.type === RevealedShapeType.AREA && revealed.shape.outline)
    camera.fitRegionAndPaint(revealed.answer, revealed.shape.outline, paint, answerScale(question.answer))
  else camera.fitAnswerAndPaint(revealed.answer, paint, answerScale(question.answer))
}
