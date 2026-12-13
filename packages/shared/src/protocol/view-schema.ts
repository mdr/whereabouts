/**
 * A schema for the game state the server sends (GameView), for the tests: the
 * client trusts the server and casts, since checking a reveal with every
 * player's paint costs a slow phone 100 ms or more per message. The server
 * tests check every state message against it, and a type test keeps it the
 * same as GameView. Strict objects, so a field the type lacks fails too.
 */
import { z } from "zod"
import { PlayerColourSchema } from "../colours.ts"
import {
  CommonsFileSchema,
  FlagCodeSchema,
  OutlineIdSchema,
  PlaceIdSchema,
  PlayerIdSchema,
  PlayerNameSchema,
  RoomCodeSchema,
  WikiTitleSchema
} from "../ids.ts"
import { HintAxisSchema } from "../hints.ts"
import { Role, YouRoleType } from "../roles.ts"
import { KernelIdSchema } from "../scoring/scoring.ts"
import { H3CellSchema, H3ResolutionSchema } from "../h3.ts"
import { MapDetailSchema, MixSchema } from "./config.ts"
import { Phase, PictureType, RoundGuessType } from "./views.ts"
import { AnswerType, ClueType, FeatureType, QuestionType, Surface } from "../questions.ts"
import { DegreesSchema, InstantSchema, KmSchema, MsSchema, PointsSchema } from "../units.ts"

const PaintSchema = z.strictObject({ cells: z.record(H3CellSchema, z.number()), floor: z.number() })

const LatLonSchema = z.strictObject({ lat: DegreesSchema, lon: DegreesSchema })

const PhotoClueViewSchema = z.strictObject({ type: z.literal(ClueType.PHOTO), image: CommonsFileSchema })
const NameClueViewSchema = z.strictObject({ type: z.literal(ClueType.NAME), prompt: z.string() })
const FlagClueViewSchema = z.strictObject({ type: z.literal(ClueType.FLAG), flag: FlagCodeSchema })
const PointAnswerViewSchema = z.strictObject({ type: z.literal(AnswerType.POINT), tolerance: KmSchema })
const AreaAnswerViewSchema = z.strictObject({
  type: z.literal(AnswerType.AREA),
  tolerance: KmSchema,
  outline: OutlineIdSchema,
  surface: z.enum(Surface),
  disputed: OutlineIdSchema.optional()
})
const AnswerViewSchema = z.discriminatedUnion("type", [PointAnswerViewSchema, AreaAnswerViewSchema])

const QuestionViewSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal(QuestionType.LANDMARK), clue: PhotoClueViewSchema, answer: PointAnswerViewSchema }),
  z.strictObject({ type: z.literal(QuestionType.PLACE), clue: NameClueViewSchema, answer: PointAnswerViewSchema }),
  z.strictObject({
    type: z.literal(QuestionType.COUNTRY),
    clue: NameClueViewSchema,
    answer: AnswerViewSchema,
    countryFlag: FlagCodeSchema.optional()
  }),
  z.strictObject({ type: z.literal(QuestionType.FLAG), clue: FlagClueViewSchema, answer: AnswerViewSchema }),
  z.strictObject({
    type: z.literal(QuestionType.FEATURE),
    feature: z.enum(FeatureType),
    clue: NameClueViewSchema,
    answer: AreaAnswerViewSchema
  }),
  z.strictObject({ type: z.literal(QuestionType.STATE), clue: NameClueViewSchema, answer: AnswerViewSchema }),
  z.strictObject({ type: z.literal(QuestionType.PART_OF_COUNTRY), clue: NameClueViewSchema, answer: AnswerViewSchema })
])

const PhotoPictureSchema = z.strictObject({ type: z.literal(PictureType.PHOTO), photo: CommonsFileSchema })
const FlagPictureSchema = z.strictObject({ type: z.literal(PictureType.FLAG), flag: FlagCodeSchema })
const PictureSchema = z.discriminatedUnion("type", [PhotoPictureSchema, FlagPictureSchema])
const ShapePictureSchema = z.strictObject({
  type: z.literal(PictureType.SHAPE),
  outline: OutlineIdSchema,
  centre: LatLonSchema
})
const NoPictureSchema = z.strictObject({ type: z.literal(PictureType.NONE) })
const PlayedRoundPictureSchema = z.discriminatedUnion("type", [
  PhotoPictureSchema,
  FlagPictureSchema,
  ShapePictureSchema,
  NoPictureSchema
])

const SeatViewShape = {
  id: PlayerIdSchema,
  name: PlayerNameSchema,
  connected: z.boolean(),
  isHost: z.boolean()
}

const SpectatorViewSchema = z.strictObject({ ...SeatViewShape, type: z.literal(Role.SPECTATOR) })

const PlayingPlayerViewSchema = z.strictObject({
  ...SeatViewShape,
  type: z.literal(Role.PLAYER),
  colour: PlayerColourSchema,
  locked: z.boolean(),
  score: PointsSchema,
  rank: z.number().int(),
  previousRank: z.number().int().optional()
})

const RoundResultViewSchema = z.strictObject({
  playerId: PlayerIdSchema,
  name: PlayerNameSchema,
  colour: PlayerColourSchema,
  score: PointsSchema,
  guess: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal(RoundGuessType.PASSED) }),
    z.strictObject({
      type: z.literal(RoundGuessType.PAINTED),
      paint: PaintSchema,
      resolution: H3ResolutionSchema,
      parts: z.discriminatedUnion("type", [
        z.strictObject({ type: z.literal(AnswerType.POINT), A: z.number(), B: z.number() }),
        z.strictObject({ type: z.literal(AnswerType.AREA), shape: PointsSchema, nearness: PointsSchema })
      ])
    })
  ]),
  hint: HintAxisSchema.optional(),
  speed: z.strictObject({ accuracy: PointsSchema, factor: z.number() }).optional()
})

const SpectatingSchema = z.strictObject({ type: z.literal(YouRoleType.SPECTATOR) })
const YouShape = {
  id: PlayerIdSchema,
  name: PlayerNameSchema,
  isHost: z.boolean(),
  nextHost: PlayerIdSchema.optional()
}
const SeatedYouShape = {
  ...YouShape,
  role: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal(YouRoleType.PLAYING), colour: PlayerColourSchema }),
    SpectatingSchema
  ])
}
const RoundYouShape = {
  ...YouShape,
  role: z.discriminatedUnion("type", [
    z.strictObject({
      type: z.literal(YouRoleType.PLAYING),
      colour: PlayerColourSchema,
      locked: z.boolean(),
      hintsLeft: z.number().int().optional()
    }),
    z.strictObject({ type: z.literal(YouRoleType.JOINED_LATE), colour: PlayerColourSchema }),
    SpectatingSchema
  ]),
  hint: z.strictObject({ axis: HintAxisSchema, from: DegreesSchema, to: DegreesSchema }).optional()
}

const ViewShape = {
  code: RoomCodeSchema,
  config: z.strictObject({
    roundLength: MsSchema.optional(),
    mix: MixSchema,
    mapDetail: MapDetailSchema,
    kernelId: KernelIdSchema,
    hints: z.number().int().optional(),
    speedBonus: z.boolean()
  }),
  serverTime: InstantSchema,
  players: z.array(PlayingPlayerViewSchema),
  spectators: z.array(SpectatorViewSchema)
}

const RoundViewSchema = z.strictObject({
  index: z.number().int(),
  total: z.number().int(),
  question: QuestionViewSchema,
  deadline: InstantSchema.optional()
})
const RevealViewSchema = z.strictObject({
  index: z.number().int(),
  total: z.number().int(),
  question: QuestionViewSchema,
  answer: LatLonSchema,
  place: PlaceIdSchema,
  label: z.string(),
  wiki: WikiTitleSchema,
  photo: CommonsFileSchema.optional(),
  partOf: z.strictObject({ status: z.string(), flag: FlagCodeSchema }).optional(),
  results: z.array(RoundResultViewSchema),
  ready: z.array(PlayerIdSchema)
})
const FinalStandingSchema = z.strictObject({
  playerId: PlayerIdSchema,
  name: PlayerNameSchema,
  colour: PlayerColourSchema,
  total: PointsSchema,
  rounds: z.array(z.strictObject({ score: PointsSchema.optional() }))
})
const PlayedRoundSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal(QuestionType.COUNTRY),
    label: z.string(),
    picture: z.discriminatedUnion("type", [ShapePictureSchema, NoPictureSchema]),
    countryFlag: FlagCodeSchema.optional()
  }),
  z.strictObject({
    type: z.literal(QuestionType.FEATURE),
    label: z.string(),
    feature: z.enum(FeatureType),
    picture: ShapePictureSchema
  }),
  z.strictObject({
    type: z.enum([
      QuestionType.LANDMARK,
      QuestionType.PLACE,
      QuestionType.FLAG,
      QuestionType.STATE,
      QuestionType.PART_OF_COUNTRY
    ]),
    label: z.string(),
    picture: PlayedRoundPictureSchema
  })
])
const AwardSchema = z.strictObject({
  emoji: z.string(),
  title: z.string(),
  playerIds: z.union([z.tuple([PlayerIdSchema]), z.tuple([PlayerIdSchema, PlayerIdSchema])]),
  line: z.string()
})

const LobbyGameViewSchema = z.strictObject({
  ...ViewShape,
  phase: z.literal(Phase.LOBBY),
  you: z.strictObject(SeatedYouShape),
  upcoming: PictureSchema.optional()
})
const GuessingGameViewSchema = z.strictObject({
  ...ViewShape,
  phase: z.literal(Phase.GUESSING),
  you: z.strictObject({ ...RoundYouShape, paint: PaintSchema.optional() }),
  round: RoundViewSchema,
  upcoming: PictureSchema.optional()
})
const RevealGameViewSchema = z.strictObject({
  ...ViewShape,
  phase: z.literal(Phase.REVEAL),
  you: z.strictObject(RoundYouShape),
  reveal: RevealViewSchema,
  upcoming: PictureSchema.optional()
})
const ResultsGameViewSchema = z.strictObject({
  ...ViewShape,
  phase: z.literal(Phase.RESULTS),
  you: z.strictObject(SeatedYouShape),
  results: z.array(FinalStandingSchema),
  playedRounds: z.array(PlayedRoundSchema),
  awards: z.array(AwardSchema)
})

export const GameViewSchema = z.discriminatedUnion("phase", [
  LobbyGameViewSchema,
  GuessingGameViewSchema,
  RevealGameViewSchema,
  ResultsGameViewSchema
])
