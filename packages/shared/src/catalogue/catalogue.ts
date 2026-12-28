import { z } from "zod"
import catalogueJson from "../../catalogue.json" with { type: "json" }
import placesJson from "../../places.json" with { type: "json" }
import { CatalogueEntrySchema, joinQuestion } from "./catalogue-entry.ts"
import { outlineId } from "../ids.ts"
import { placesFrom } from "./places.ts"
import {
  QUESTION_TYPES,
  QuestionType,
  isArea,
  type FlagQuestion,
  type Outline,
  type Outlines,
  type Question
} from "../questions.ts"

/** Every place, from places.json. */
export const PLACES = placesFrom(placesJson)

/** Every question, from catalogue.json, joined with its place. */
export const CATALOGUE: readonly Question[] = z
  .array(CatalogueEntrySchema)
  .parse(catalogueJson)
  .map((entry) => joinQuestion(entry, PLACES))

/** The types with questions painted whole, which need the outlines. */
export const AREA_TYPES: readonly QuestionType[] = QUESTION_TYPES.filter((type) =>
  CATALOGUE.some((question) => question.type === type && isArea(question))
)

/** outlines.json as read. */
export const outlinesFrom = (json: Record<string, number[][][][]>): Outlines =>
  new Map(Object.entries(json).map(([id, outline]) => [outlineId(id), outline as Outline]))

/** The questions of these types. Games, practice and score review all draw from here. */
export const poolOf = (catalogue: readonly Question[], types: readonly QuestionType[]): Question[] =>
  catalogue.filter((question) => types.includes(question.type))

export const isFlagQuestion = (question: Question): question is FlagQuestion => question.type === QuestionType.FLAG
