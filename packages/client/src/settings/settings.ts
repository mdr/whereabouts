/** Per-browser preferences and identity, persisted where it makes sense. */
import { effect, signal, type Signal } from "@preact/signals"
import { z } from "zod"
import { DEFAULT_KERNEL, KernelIdSchema } from "@whereabouts/shared/scoring/scoring"
import { MapDetailSchema, MapDetail } from "@whereabouts/shared/protocol/config"
import { QuestionType } from "@whereabouts/shared/questions"
import {
  PlayerNameSchema,
  PlayerTokenSchema,
  RoomCodeSchema,
  playerToken,
  type PlayerName,
  type PlayerToken
} from "@whereabouts/shared/ids"
import { ScoreTargetSchema } from "@whereabouts/shared/scoring/score-target"
import { ScoreVerdictSchema } from "@whereabouts/shared/scoring/score-verdict"

/** A stored value that fails `schema`, such as one an older version wrote, starts from the initial value. */
const persisted = <S extends z.ZodType>(
  key: string,
  schema: S,
  initial: z.output<S>,
  storage: Storage = localStorage
): Signal<z.output<S>> => {
  let start = initial
  try {
    const parsed = schema.safeParse(storage.getItem(key))
    if (parsed.success) start = parsed.data
  } catch {
    /* storage unavailable */
  }
  const setting = signal(start)
  effect(() => {
    try {
      storage.setItem(key, String(setting.value))
    } catch {
      /* ignore */
    }
  })
  return setting
}

/** An enum value saved before the enums, in lower case with hyphens, read as its member. */
const oldEnumValue = <S extends z.ZodType>(schema: S): z.ZodPreprocess<S> =>
  z.preprocess((value) => (typeof value === "string" ? value.toUpperCase().replaceAll("-", "_") : value), schema)

/** Like persisted, for a JSON value; anything unreadable or failing `schema` starts from the initial value. */
const persistedJson = <S extends z.ZodType>(key: string, schema: S, initial: z.output<S>): Signal<z.output<S>> => {
  let start = initial
  try {
    const raw = localStorage.getItem(key) ?? undefined
    const parsed = raw === undefined ? undefined : schema.safeParse(JSON.parse(raw))
    if (parsed?.success) start = parsed.data
  } catch {
    /* storage unavailable, or not JSON */
  }
  const setting = signal(start)
  effect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(setting.value))
    } catch {
      /* ignore */
    }
  })
  return setting
}

/** An array whose unreadable entries are dropped rather than losing the rest. */
const readableOf = <T>(schema: z.ZodType<T>): z.ZodType<T[]> =>
  z.array(z.unknown()).transform((all) =>
    all.flatMap((value) => {
      const parsed = schema.safeParse(value)
      return parsed.success ? [parsed.data] : []
    })
  )

/** The name as last typed, which may not yet be one a game accepts (see nameToJoin). */
export const savedName = persisted("wa.name", z.string(), "")
export const cheatLiveScore = persisted("wa.cheat", z.stringbool(), true)
/**
 * Practice scores with the same kernel as games unless the dev drawer picks
 * another. A new key: "wa.kernel" was written on every visit while practice
 * defaulted to the single Gaussian, so its value says nothing about a choice.
 */
export const soloKernelId = persisted("wa.practiceKernel", oldEnumValue(KernelIdSchema), DEFAULT_KERNEL.id)
try {
  localStorage.removeItem("wa.kernel")
} catch {
  /* storage unavailable */
}
/** The types practice asked when it offered one pool at a time, by that pool's old name. */
const oldPracticeTypes = (): QuestionType[] | undefined => {
  const pools: Record<string, QuestionType[]> = {
    places: [QuestionType.LANDMARK, QuestionType.PLACE],
    countries: [QuestionType.COUNTRY],
    flags: [QuestionType.FLAG],
    features: [QuestionType.FEATURE],
    states: [QuestionType.STATE]
  }
  try {
    const old = localStorage.getItem("wa.practicePool") ?? undefined
    localStorage.removeItem("wa.practicePool")
    return old === undefined ? undefined : pools[old]
  } catch {
    return undefined
  }
}
/** The types of question practice asks, stored comma-separated; a type no longer offered is dropped. */
export const soloTypes = persisted(
  "wa.practiceTypes",
  z
    .string()
    .transform((text) => text.split(",").filter((name) => z.enum(QuestionType).safeParse(name).success))
    .pipe(z.array(z.enum(QuestionType)).min(1)),
  oldPracticeTypes() ?? [QuestionType.LANDMARK, QuestionType.PLACE]
)

/** Map detail while guessing in practice (one of MAP_DETAILS). */
export const soloMapDetail = persisted("wa.mapDetail", oldEnumValue(MapDetailSchema), MapDetail.MINIMAL)
/** On the reveal of a flag round, every country's flag on the map. */
export const allFlags = persisted("wa.allFlags", z.stringbool(), false)
/** In a headset, see the room round the globe rather than space. */
export const headsetPassthrough = persisted("wa.passthrough", z.stringbool(), false)
/** Begin each round on the Pan tool rather than Paint; tablet players often want to look first. */
export const startOnPan = persisted("wa.startOnPan", z.stringbool(), false)
/** Paint on a globe instead of the flat map. */
export const globeView = persisted("wa.globe", z.stringbool(), false)
/** Game sounds on this device: the spray, the countdown and the round cues. */
export const soundOn = persisted("wa.sound", z.stringbool(), true)
/**
 * The setup this browser last chose as host (see host-setup.ts). Stored as
 * read, so each value is checked before it is used.
 */
export const hostSetup = persistedJson("wa.hostSetup", z.unknown(), {})
/** The score review's set of guesses (see score-review.ts), and the verdicts given on this browser. */
export const reviewSet = persistedJson("wa.reviewSet", z.number().int().min(1), 1)
export const scoreVerdicts = persistedJson("wa.scoreVerdicts", readableOf(ScoreVerdictSchema), [])
/** What practice paint should have scored, saved in the dev drawer on this browser. */
export const scoreTargets = persistedJson("wa.scoreTargets", readableOf(ScoreTargetSchema), [])

const randomToken = (): PlayerToken => {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return playerToken(Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(""))
}

/**
 * Reconnect token. Session storage so two tabs in one browser are two
 * players, while a refresh of one tab keeps its seat.
 */
const storedToken = persisted("wa.token", PlayerTokenSchema, randomToken(), sessionStorage)

export const seatToken = (): PlayerToken => storedToken.value

/** Forget this tab's seat, e.g. after the host removed us; the next join is as a new player. */
export const resetPlayerToken = (): void => {
  storedToken.value = randomToken()
}

/**
 * Name handed from the home screen to the game screen when joining by code
 * there, so the player is not asked to confirm it a second time. Arriving by
 * link leaves this undefined and the game screen asks.
 */
export const nameHandoff = signal<PlayerName | undefined>(undefined)

/** Handed over with the name when the home screen's "Just watch" was used. */
export const watchHandoff = signal(false)

/**
 * Whether this tab asked to watch the game it joined. A spectator who did
 * not ask was seated as one because the game was full, and is told so.
 */
export const askedToWatch = signal(false)

/**
 * The game this tab last sat in. A refresh of that tab reclaims the seat by
 * token, so it should not ask for a name again.
 */
export const joinedCode = persisted("wa.joined", RoomCodeSchema.or(z.literal("")), "", sessionStorage)

/** A typed name as a game takes it, or undefined if it would not. */
export const nameToJoin = (typed: string): PlayerName | undefined => {
  const parsed = PlayerNameSchema.safeParse(typed)
  return parsed.success ? parsed.data : undefined
}
