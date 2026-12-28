import type { PlayerId } from "@whereabouts/shared/ids"

export interface LobbyCue {
  /** For each newcomer, how many people besides you were there before them. */
  joined: number[]
  left: boolean
}

/** Who came and went between two looks at the lobby. `before` is undefined on the first look, which cues nothing. */
export const lobbyCue = (before: PlayerId[] | undefined, after: PlayerId[], you: PlayerId): LobbyCue => {
  if (!before) return { joined: [], left: false }
  const others = after.filter((id) => id !== you)
  const stayed = others.filter((id) => before.includes(id)).length
  return {
    joined: others.slice(stayed).map((_, index) => stayed + index),
    left: before.some((id) => !after.includes(id))
  }
}
