// Re-scores playtesters' guesses (docs/score-targets/, saved with the practice
// dev drawer's "What should this score?") by today's rule, beside what they
// thought each should get.
//
// Usage, from packages/shared:
//   node --import amaro/transform --enable-source-maps scripts/score-targets.ts ../../docs/score-targets/<file>.jsonl
import { readFileSync } from "node:fs"
import { PaintLayer } from "../src/paint/paint.ts"
import { AnswerType } from "../src/questions.ts"
import { scoreAnswer } from "../src/scoring/regions.ts"
import { ScoreTargetSchema } from "../src/scoring/score-target.ts"
import { CaseQuestionType, decodeCase } from "../src/scoring/scoring-case.ts"
import { buildDistribution } from "../src/scoring/scoring.ts"
import { areaOf, questionById } from "./catalogue.ts"

const file = process.argv[2]
if (!file) throw new Error("name a file of score targets")

const pad = (value: number): string => String(Math.round(value)).padStart(6)
const typicalMiss = (misses: number[]): number =>
  Math.sqrt(misses.reduce((sum, miss) => sum + miss * miss, 0) / misses.length)

const missesThen: number[] = []
const missesNow: number[] = []
console.log("wanted  then   now")
for (const line of readFileSync(file, "utf8").trim().split("\n")) {
  const target = ScoreTargetSchema.parse(JSON.parse(line))
  const { question, cells, floor } = await decodeCase(target.case)
  const painted = buildDistribution(PaintLayer.fromRecord(cells).toCells(), floor)
  const asked = question.type === CaseQuestionType.REGION ? questionById(question.id) : undefined
  if (question.type === CaseQuestionType.REGION && !asked) throw new Error(`no question with id ${question.id}`)
  const { score } = scoreAnswer(painted, asked ? areaOf(asked) : { type: AnswerType.POINT, at: question.answer })
  missesThen.push(target.score - target.shouldBe)
  missesNow.push(score - target.shouldBe)
  console.log(`${pad(target.shouldBe)}${pad(target.score)}${pad(score)}  ${target.label}  ${target.note ?? ""}`)
}
console.log(`\nTypical miss (RMS): ${pad(typicalMiss(missesThen))} then, ${pad(typicalMiss(missesNow))} now`)
