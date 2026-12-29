import { AnswerType } from "../questions.ts"
import { describe, expect, it } from "vite-plus/test"
import { PaintLayer } from "../paint/paint.ts"
import { CaseQuestionType, ScoringRule, decodeCase, encodeCase, type ScoringCase } from "./scoring-case.ts"
import { flagCode, questionId } from "../ids.ts"
import { KernelId } from "./scoring.ts"

const sample = (): ScoringCase => {
  const layer = new PaintLayer()
  layer.stamp({ lat: 48.86, lon: 2.35 }, 80, 1)
  layer.stamp({ lat: 48.9, lon: 2.5 }, 30, 0.6)
  layer.stamp({ lat: 51.5, lon: -0.12 }, 400, 0.3)
  return {
    question: {
      type: CaseQuestionType.PHOTO,
      id: questionId("eiffel-tower"),
      label: 'The "Iron Lady", Paris',
      answer: { lat: 48.8584, lon: 2.2945 },
      tolerance: 25
    },
    kernel: ScoringRule.AVERAGE_MISS,
    floor: 0.05,
    resolution: 6,
    score: 412.3,
    parts: { type: AnswerType.POINT, nearness: 412.3 },
    cells: layer.toRecord()
  }
}

describe("scoring cases", () => {
  it("round-trip the question, scoring and paint", async () => {
    const scoringCase = sample()
    const back = await decodeCase(await encodeCase(scoringCase))
    expect(back.question).toEqual(scoringCase.question)
    expect([back.kernel, back.floor, back.resolution, back.score, back.parts]).toEqual([
      scoringCase.kernel,
      scoringCase.floor,
      scoringCase.resolution,
      scoringCase.score,
      scoringCase.parts
    ])
    expect(Object.keys(back.cells).sort()).toEqual(Object.keys(scoringCase.cells).sort())
    const max = Math.max(...Object.values(scoringCase.cells))
    for (const [cell, value] of Object.entries(scoringCase.cells))
      expect(Math.abs(back.cells[cell]! - value)).toBeLessThan(max * 1e-4)
  })

  it("keep a country round's parts and flag", async () => {
    const scoringCase: ScoringCase = {
      ...sample(),
      question: {
        type: CaseQuestionType.REGION,
        id: questionId("germany-region"),
        label: "Germany",
        answer: { lat: 51.1, lon: 10.4 },
        tolerance: 77.3,
        flag: flagCode("de")
      },
      parts: { type: AnswerType.AREA, nearness: 640.2, coverage: 0.4215 }
    }
    const back = await decodeCase(await encodeCase(scoringCase))
    expect(back.question).toEqual(scoringCase.question)
    expect(back.parts).toEqual(scoringCase.parts)
  })

  it("read cases copied before their words were upper case, and leave out an earlier rule's parts", async () => {
    const text = (await encodeCase(sample()))
      .replace("question: PHOTO", "question: photo")
      .replace("kernel: AVERAGE_MISS", "kernel: multi-equal")
      .replace(/^score: .*$/m, "score: 412.3 A=0.5312 B=0.6501")
    const back = await decodeCase(text)
    expect([back.question.type, back.kernel, back.score, back.parts]).toEqual([
      CaseQuestionType.PHOTO,
      KernelId.MULTI_EQUAL,
      412.3,
      undefined
    ])
  })

  it("survive chat around it, indentation and rewrapping", async () => {
    const text = await encodeCase(sample())
    const [header, payload] = [text.split("\n").slice(0, 6), text.split("\n").slice(6, -1).join("")]
    const mangled = [
      "Here's one where the wide blob scores oddly:",
      "",
      ...header.map((line) => `  ${line}  `),
      ...(payload.match(/.{1,31}/g) ?? []).map((line) => `    ${line}`),
      "",
      "  end",
      "What do you think?"
    ].join("\r\n")
    expect((await decodeCase(mangled)).cells).toEqual((await decodeCase(text)).cells)
  })

  it("say so when the paste was cut short", async () => {
    const text = await encodeCase(sample())
    await expect(decodeCase(text.slice(0, text.lastIndexOf("\n")))).rejects.toThrow(/cut off/)
  })
})
