/**
 * The questions a round can ask. Each is about a place, and has a type (its
 * slot in a game's mix and practice's choice), a clue (what the player sees)
 * and an answer (what they mark, and so how it is scored). A Question here
 * is as the game sees it, joined with its place (see catalogue-entry.ts).
 */
import { z } from "zod"
import type { LatLon, MultiPolygon } from "./geo.ts"
import { DegreesSchema, type Km } from "./units.ts"
import {
  CommonsFileSchema,
  type CommonsFile,
  type FlagCode,
  type OutlineId,
  type PlaceId,
  type QuestionId,
  type WikiTitle
} from "./ids.ts"

/** In the order the host and practice list them. */
export enum QuestionType {
  LANDMARK = "LANDMARK",
  PLACE = "PLACE",
  COUNTRY = "COUNTRY",
  FLAG = "FLAG",
  FEATURE = "FEATURE",
  STATE = "STATE",
  PART_OF_COUNTRY = "PART_OF_COUNTRY"
}

export const QUESTION_TYPES: readonly QuestionType[] = Object.values(QuestionType)

export enum ClueType {
  PHOTO = "PHOTO",
  NAME = "NAME",
  FLAG = "FLAG"
}

export enum AnswerType {
  POINT = "POINT",
  AREA = "AREA"
}

export enum FeatureType {
  ISLAND = "ISLAND",
  LAKE = "LAKE",
  SEA = "SEA"
}

/** What an area answer is painted on: trimming drops paint off it. */
export enum Surface {
  LAND = "LAND",
  SEA = "SEA",
  LAKE = "LAKE"
}

/** Painted on a lake or sea: trimming drops paint on land. */
export const onWater = (surface: Surface): boolean => surface !== Surface.LAND

export interface PhotoClue {
  type: ClueType.PHOTO
  /** Wikimedia Commons file name (without the File: prefix). */
  image: CommonsFile
}

export interface NameClue {
  type: ClueType.NAME
  /** The question as asked, naming the place: phrasings vary too much to build. */
  prompt: string
}

/** The place's flag. */
export interface FlagClue {
  type: ClueType.FLAG
  flag: FlagCode
}

export type Clue = PhotoClue | NameClue | FlagClue

export interface PointAnswer {
  type: AnswerType.POINT
  at: LatLon
}

/** The distance scale every point answer is scored with, the same for all so none hints at its place's size. */
export const POINT_SCALE: Km = 150

/** What an answer, or what players see of one, says of its scale. */
export type ScaledAnswer = Pick<PointAnswer, "type"> | Pick<AreaAnswer, "type" | "tolerance">

/** The distance scale an answer is scored with: a point's, or the area's own tolerance. */
export const answerScale = (answer: ScaledAnswer): Km =>
  answer.type === AnswerType.AREA ? answer.tolerance : POINT_SCALE

/** The place's area. */
export interface AreaAnswer {
  type: AnswerType.AREA
  outline: OutlineId
  /** Area-weighted centre, for framing the map. */
  centre: LatLon
  /** A fifth of the area's equivalent radius, sqrt(area / pi). */
  tolerance: Km
  surface: Surface
  /** Land in dispute, cut out of the outline: paint there is not scored. */
  disputed?: OutlineId
}

export type Answer = PointAnswer | AreaAnswer

interface QuestionBase {
  id: QuestionId
  place: PlaceId
  /** The place's name, shown after the reveal. */
  label: string
  /** English Wikipedia article title, linked from the reveal. */
  wiki: WikiTitle
}

export interface LandmarkQuestion extends QuestionBase {
  type: QuestionType.LANDMARK
  clue: PhotoClue
  answer: PointAnswer
}

export interface PlaceQuestion extends QuestionBase {
  type: QuestionType.PLACE
  clue: NameClue
  answer: PointAnswer
}

/** A country found from its name: painted whole, or marked as a point, as its flag round is. */
interface CountryQuestion extends QuestionBase {
  type: QuestionType.COUNTRY
  clue: NameClue
  answer: PointAnswer | AreaAnswer
  /** Shown beside the country's name to help players learn it. */
  countryFlag?: FlagCode
}

/** A country found from its flag: painted whole when big enough to, else marked as a point. Its wiki is the article on the flag. */
export interface FlagQuestion extends QuestionBase {
  type: QuestionType.FLAG
  clue: FlagClue
  answer: PointAnswer | AreaAnswer
}

export interface FeatureQuestion extends QuestionBase {
  type: QuestionType.FEATURE
  feature: FeatureType
  clue: NameClue
  answer: AreaAnswer
}

/** A US state: painted whole, or marked as a point when too small to paint. */
interface StateQuestion extends QuestionBase {
  type: QuestionType.STATE
  clue: NameClue
  answer: PointAnswer | AreaAnswer
}

/** How a part of a country belongs to it, for the reveal. */
export interface PartOf {
  /** Follows the place's name: "a nation of the United Kingdom". */
  status: string
  /** The country's flag. */
  flag: FlagCode
}

/** A territory, outlying island or UK nation: painted whole, or marked as a point when too small to paint. */
export interface PartOfCountryQuestion extends QuestionBase {
  type: QuestionType.PART_OF_COUNTRY
  clue: NameClue
  answer: PointAnswer | AreaAnswer
  partOf: PartOf
}

export type Question =
  | LandmarkQuestion
  | PlaceQuestion
  | CountryQuestion
  | FlagQuestion
  | FeatureQuestion
  | StateQuestion
  | PartOfCountryQuestion

/** A place's land. */
export type Outline = MultiPolygon
export type Outlines = ReadonlyMap<OutlineId, Outline>

export const LatLonSchema = z.object({ lat: DegreesSchema, lon: DegreesSchema })
export const PhotoClueSchema = z.object({ type: z.literal(ClueType.PHOTO), image: CommonsFileSchema })
export const NameClueSchema = z.object({ type: z.literal(ClueType.NAME), prompt: z.string() })

export const PHOTO_PROMPT = "Where is this?"
export const FLAG_AREA_PROMPT = "Paint the whole of the country with this flag"
export const FLAG_POINT_PROMPT = "Where is the country with this flag?"

/** The question as the player reads it. */
export const promptOf = ({ clue, answer }: { clue: Clue; answer: { type: AnswerType } }): string => {
  switch (clue.type) {
    case ClueType.PHOTO:
      return PHOTO_PROMPT
    case ClueType.NAME:
      return clue.prompt
    case ClueType.FLAG:
      return answer.type === AnswerType.AREA ? FLAG_AREA_PROMPT : FLAG_POINT_PROMPT
  }
}

/** The flag a clue shows, on a flag round. */
export const clueFlag = (clue: Clue): FlagCode | undefined => (clue.type === ClueType.FLAG ? clue.flag : undefined)

/** The photo a clue shows, on a landmark round. */
export const clueImage = (clue: Clue): CommonsFile | undefined =>
  clue.type === ClueType.PHOTO ? clue.image : undefined

/** Where an answer is: the point, or an area's centre. */
export const answerCentre = (answer: Answer): LatLon => (answer.type === AnswerType.POINT ? answer.at : answer.centre)

export const isArea = (question: Question): question is Question & { answer: AreaAnswer } =>
  question.answer.type === AnswerType.AREA

export const commonsImageUrl = (file: CommonsFile, width = 900): string =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${width}`

export const commonsPageUrl = (file: CommonsFile): string =>
  `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, "_"))}`

export const wikipediaUrl = (title: WikiTitle): string =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`

/** Two questions in one game should be at least this far apart when the pool allows. */
export const MIN_SPREAD: Km = 50

/** Deterministic shuffle so a playtest session can be replayed. */
export const shuffle = <T>(items: T[], seed: number): T[] => {
  const out = items.slice()
  let state = seed >>> 0
  const random = (): number => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}
