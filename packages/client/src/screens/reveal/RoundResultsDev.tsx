import type { PlayerId } from "@whereabouts/shared/ids"
import { RoundGuessType, type RoundResultView } from "@whereabouts/shared/protocol/views"
import { Card } from "../../ui/Card/Card"
import kit from "../../ui/kit.module.css"
import { HostTag } from "../../ui/players/HostTag/HostTag"
import { ScoreParts } from "../../ui/round/ScoreParts"

/** Developer-only: how each player's score was made up. */
export const RoundResultsDev = ({ results, host }: { results: RoundResultView[]; host: PlayerId | undefined }) => (
  <Card title="Round results">
    <ul class={kit.results}>
      {results.map((result) => (
        <li key={result.playerId}>
          <span>
            {result.name}
            {result.playerId === host && <HostTag />}
          </span>
          {result.guess.type === RoundGuessType.PAINTED && <ScoreParts parts={result.guess.parts} />}
        </li>
      ))}
    </ul>
  </Card>
)
