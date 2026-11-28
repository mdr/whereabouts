import { useEffect, useState } from "preact/hooks"
import type { GuessingGameView } from "@whereabouts/shared/protocol/views"
import { YouRoleType } from "@whereabouts/shared/roles"
import { MOST_SPEED_FACTOR, speedFactor } from "@whereabouts/shared/scoring/speed"
import { useGameService } from "../../../game-service/use-game-service"
import { speedMeterTestIds } from "./SpeedMeterTestIds"
import styles from "./SpeedMeter.module.css"

/** The multiplier locking in now would earn, for the Done button; nothing when there is none to earn. */
export const SpeedMeter = ({ view }: { view: GuessingGameView }) => {
  const game = useGameService()
  const [, force] = useState(0)
  useEffect(() => {
    const id = setInterval(() => force((tick) => tick + 1), 250)
    return () => clearInterval(id)
  }, [])
  const { role } = view.you
  const { speedBonus, roundLength } = view.config
  const { deadline } = view.round
  if (!speedBonus || roundLength === undefined || deadline === undefined) return undefined
  if (role.type !== YouRoleType.PLAYING || role.locked) return undefined
  const factor = speedFactor(roundLength - Math.max(0, game.timeUntil(deadline)), roundLength)
  return (
    <span class={styles.meter} data-testid={speedMeterTestIds.factor}>
      ×{factor.toFixed(2)}
      <span class={styles.bar} style={{ width: `${(100 * (factor - 1)) / (MOST_SPEED_FACTOR - 1)}%` }} />
    </span>
  )
}
