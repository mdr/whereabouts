// The catalogue's questions as the scoring scripts take them: one painted
// whole as its scored area (outline polygons, centre, tolerance), with its
// id and label.
import { readFileSync } from "node:fs"
import { CATALOGUE, outlinesFrom } from "../src/catalogue/catalogue.ts"
import { AnswerType, type Question } from "../src/questions.ts"
import { scoredAnswer, type Area } from "../src/scoring/regions.ts"

type ScoredQuestion = Area & { id: string; label: string }

const outlines = outlinesFrom(JSON.parse(readFileSync(new URL("../outlines.json", import.meta.url), "utf8")))

export const areaOf = (question: Question): ScoredQuestion => {
  const answer = scoredAnswer(question.answer, outlines)
  if (answer.type !== AnswerType.AREA) throw new Error(`${question.id} is not asked as an area`)
  return { id: question.id, label: question.label, ...answer }
}

export const questionById = (id: string): Question | undefined => CATALOGUE.find((question) => question.id === id)
