import { describe, expect, it } from "vite-plus/test"
import { playerId } from "@whereabouts/shared/ids"
import { lobbyCue } from "./lobby-cue"

const [you, bob, cara, dev] = [playerId("p1"), playerId("p2"), playerId("p3"), playerId("p4")]
const quiet = { joined: [], left: false }

describe("lobbyCue", () => {
  it("says nothing of the people already there when you arrive", () => {
    expect(lobbyCue(undefined, [bob, you], you)).toEqual(quiet)
  })

  it("says nothing when the same people are there, in whatever order", () => {
    expect(lobbyCue([you, bob, cara], [you, cara, bob], you)).toEqual(quiet)
  })

  it("counts who was there before each newcomer, not counting you", () => {
    expect(lobbyCue([you], [you, bob], you)).toEqual({ joined: [0], left: false })
    expect(lobbyCue([you, bob], [you, bob, cara, dev], you)).toEqual({ joined: [1, 2], left: false })
  })

  it("tells of someone leaving, and of a newcomer in the same look", () => {
    expect(lobbyCue([you, bob], [you], you)).toEqual({ joined: [], left: true })
    expect(lobbyCue([you, bob, cara], [you, cara, dev], you)).toEqual({ joined: [1], left: true })
  })

  it("never cues your own joining", () => {
    expect(lobbyCue([bob], [bob, you], you)).toEqual(quiet)
  })
})
