import { readFile } from "node:fs/promises"
import { PageObject } from "../steps.ts"
import { expect, type Page } from "@playwright/test"
import { devDrawerTestIds } from "../../../src/ui/dev/DevDrawer/DevDrawerTestIds.ts"
import { scoreTargetsTestIds } from "../../../src/screens/solo/ScoreTargets/ScoreTargetsTestIds.ts"
import { liveScoreTestIds } from "../../../src/screens/solo/LiveScore/LiveScoreTestIds.ts"
import { paintBlobsTestIds } from "../../../src/ui/map/paint/PaintBlobs/PaintBlobsTestIds.ts"

/** The playtest drawer that `?dev` adds on the right. */
export class DevDrawer extends PageObject {
  readonly #page: Page

  constructor(page: Page) {
    super()
    this.#page = page
  }

  /** The share of paint in each blob, as one line. */
  async blobs(): Promise<string> {
    const lines = await this.#page.getByTestId(paintBlobsTestIds.blobs).innerText()
    return lines.replace(/\s+/g, " ")
  }

  async expectShown(): Promise<void> {
    await expect(this.#page.getByTestId(devDrawerTestIds.badge), "the dev drawer is shown").toHaveText("DEV")
  }

  /** Save what the paint should score, with Enter in the score field. */
  async saveScoreTarget(shouldBe: number, note: string): Promise<void> {
    await this.#page.getByTestId(scoreTargetsTestIds.noteInput).fill(note)
    await this.#page.getByTestId(scoreTargetsTestIds.shouldBeInput).fill(String(shouldBe))
    await this.#page.getByTestId(scoreTargetsTestIds.shouldBeInput).press("Enter")
  }

  async expectScoreTargets(count: number): Promise<void> {
    await expect(this.#page.getByTestId(scoreTargetsTestIds.saved), `${count} scores are saved`).toHaveCount(count)
  }

  /** The newest saved score is the one the live score shows. */
  async expectNewestTargetScoredAsLive(): Promise<void> {
    const saved = await this.#page.getByTestId(scoreTargetsTestIds.saved).first().innerText()
    const score = /got (\d+)/.exec(saved)?.[1] ?? "no score"
    await expect(this.#page.getByTestId(liveScoreTestIds.score), "the live score is the one saved").toHaveText(score)
  }

  async removeNewestScoreTarget(): Promise<void> {
    await this.#page.getByTestId(scoreTargetsTestIds.removeButton).first().click()
  }

  /** The exported file's text. */
  async exportScoreTargets(): Promise<string> {
    const [download] = await Promise.all([
      this.#page.waitForEvent("download"),
      this.#page.getByTestId(scoreTargetsTestIds.exportButton).click()
    ])
    return readFile(await download.path(), "utf8")
  }

  async hide(): Promise<void> {
    await this.#page.getByTestId(devDrawerTestIds.drawer).getByRole("button", { name: "Hide" }).click()
  }

  async expectAbsent(): Promise<void> {
    await expect(this.#page.getByTestId(devDrawerTestIds.drawer), "there is no dev drawer").toHaveCount(0)
  }
}
