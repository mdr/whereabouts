// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vite-plus/test"
import { testTelemetry, type TestTelemetry } from "../telemetry/test-telemetry"
import { ANALYTICS_CODES, WEB_LOG_CODES } from "@whereabouts/shared/telemetry/web-codes"
import type { WSClientOptions } from "@rivalis/browser"
import { CloseReason } from "@whereabouts/shared/close-reason"
import { HintAxis } from "@whereabouts/shared/hints"
import { placeId, playerId, playerName, playerToken, roomCode, wikiTitle } from "@whereabouts/shared/ids"
import { Role } from "@whereabouts/shared/roles"
import { viewIn } from "@whereabouts/shared/game/view-in"
import { decodePaint, encodePaint } from "@whereabouts/shared/paint/paint-wire"
import { GameEntryType, decodeTicket, type Ticket } from "@whereabouts/shared/protocol/ticket"
import { ClientTopic } from "@whereabouts/shared/protocol/client-messages"
import { SocketEvent } from "@whereabouts/shared/protocol/socket-event"
import { ServerTopic, revealMessage, stateMessage } from "@whereabouts/shared/protocol/server-messages"
import { type GameView, type RoundReveal, Phase, type RevealGameView } from "@whereabouts/shared/protocol/views"
import { OnlineGameService, type GameClient } from "./online-game-service"
import { ConnectionStatus } from "./connection-state"
import { ConfigureOrigin } from "./game-service"
import { RejectionAction, type Rejection } from "../net/rejection"
import { makeGuessingView, makeLobbyView, makeQuestionView, makeRevealView } from "../test-view"
import { PING_EVERY, PONG_WITHIN } from "../net/heartbeat"
import { reloadForNewBuild } from "../net/stale-build"

vi.mock("../net/stale-build", () => ({ reloadForNewBuild: vi.fn(() => false) }))

const encoder = new TextEncoder()

class FakeClient implements GameClient {
  connected = false
  readonly tickets: string[] = []
  readonly sent: ClientTopic[] = []
  readonly bodies: unknown[] = []
  private readonly listeners = new Map<string, (arg?: unknown) => void>()

  readonly options: WSClientOptions

  constructor(options: WSClientOptions) {
    this.options = options
  }

  connect(ticket: string): void {
    this.tickets.push(ticket)
  }
  disconnect(): void {
    this.connected = false
  }
  send(topic: ClientTopic, body: string | Uint8Array): void {
    this.sent.push(topic)
    this.bodies.push(typeof body === "string" && body !== "" ? JSON.parse(body) : body)
  }
  on(event: string, listener: (payload: never) => void): this {
    this.listeners.set(event, listener as (payload?: unknown) => void)
    return this
  }

  emit(event: string, payload?: unknown): void {
    this.listeners.get(event)?.(payload)
  }
  open(): void {
    this.connected = true
    this.emit(SocketEvent.CONNECT)
  }
  close(): void {
    this.connected = false
    this.emit(SocketEvent.DISCONNECT)
  }
  state(view: GameView): void {
    this.emit(ServerTopic.STATE, encoder.encode(JSON.stringify(stateMessage(view))))
  }
  async nextTicket(): Promise<Ticket | CloseReason.OUTDATED | undefined> {
    return decodeTicket(await this.options.getTicket!())
  }
}

const TICKET = {
  token: playerToken("t".repeat(16)),
  name: playerName("Alice"),
  entry: { type: GameEntryType.HOST as const }
}

const connected = (
  ticket: Omit<Ticket, "v"> = TICKET
): { conn: OnlineGameService; client: FakeClient; clients: FakeClient[]; telemetry: TestTelemetry } => {
  const clients: FakeClient[] = []
  const telemetry = testTelemetry()
  const conn = new OnlineGameService(telemetry, (_url, options) => {
    const c = new FakeClient(options)
    clients.push(c)
    return c
  })
  conn.connect(ticket)
  return { conn, client: clients[0]!, clients, telemetry }
}

const rejectionOf = (conn: OnlineGameService): Rejection | undefined =>
  conn.status.value.type === ConnectionStatus.REJECTED ? conn.status.value.rejection : undefined

describe("OnlineGameService status", () => {
  afterEach(() => vi.useRealTimers())

  it("is connecting while it dials, and connected once in", () => {
    const { conn, client } = connected()
    expect(conn.status.value.type).toBe(ConnectionStatus.CONNECTING)
    client.open()
    expect(conn.status.value.type).toBe(ConnectionStatus.CONNECTED)
  })

  it("logs each change of connection, and tags later records with the player once in a game", () => {
    const { client, telemetry } = connected()
    client.open()
    client.close()
    expect(telemetry.entries.map((entry) => entry.fields["status"])).toEqual([
      ConnectionStatus.CONNECTING,
      ConnectionStatus.CONNECTED,
      ConnectionStatus.DISCONNECTED
    ])
    expect(telemetry.codes()).toEqual(Array(3).fill(WEB_LOG_CODES.connection.changed))
    client.open()
    client.state(makeLobbyView())
    expect(telemetry.playerId).toBe(makeLobbyView().you.id)
  })

  it("tracks a command, saying whether it could reach the server", () => {
    const { conn, client, telemetry } = connected()
    conn.lock()
    expect(telemetry.lastFields(ANALYTICS_CODES.guess.lockedIn)).toEqual({ online: false })
    client.open()
    conn.hint(HintAxis.LATITUDE)
    expect(telemetry.lastFields(ANALYTICS_CODES.hint.taken)).toEqual({ axis: HintAxis.LATITUDE })
  })

  it("logs the host's saved setup going back, but tracks only a change the host makes", () => {
    const { conn, client, telemetry } = connected()
    client.open()
    telemetry.entries.length = 0
    conn.configure({ hints: 1, roundLength: 30_000 }, ConfigureOrigin.SAVED)
    conn.configure({ hints: 2 })
    expect(telemetry.codes()).toEqual([WEB_LOG_CODES.setup.restored, ANALYTICS_CODES.setup.changed])
    expect(telemetry.lastFields(WEB_LOG_CODES.setup.restored)).toEqual({ settings: "hints,roundLength" })
  })

  it("is disconnected when a connection drops", () => {
    const { conn, client } = connected()
    client.open()
    client.close()
    expect(conn.status.value.type).toBe(ConnectionStatus.DISCONNECTED)
  })

  it("is still connecting while it retries before the first state arrives", () => {
    const { conn, client } = connected()
    client.open()
    client.close()
    client.emit(SocketEvent.RECONNECTING)
    expect(conn.status.value.type).toBe(ConnectionStatus.CONNECTING)
  })

  it("stays disconnected while it retries a game it was in", () => {
    const { conn, client } = connected()
    client.open()
    client.state(makeLobbyView())
    client.close()
    client.emit(SocketEvent.RECONNECTING)
    expect(conn.status.value.type).toBe(ConnectionStatus.DISCONNECTED)
  })

  it("gives up getting in after 20 tries, offering to try again", () => {
    const { conn, client } = connected()
    client.emit(SocketEvent.RECONNECTING, encoder.encode("20"))
    expect(conn.status.value.type).toBe(ConnectionStatus.CONNECTING)
    client.emit(SocketEvent.RECONNECTING, encoder.encode("21"))
    expect(conn.status.value.type).toBe(ConnectionStatus.REJECTED)
    expect(rejectionOf(conn)).toMatchObject({ title: "Lost the connection", action: RejectionAction.RETRY })
  })

  it("keeps trying to get back into a game for as long as it takes", () => {
    const { conn, client } = connected()
    client.open()
    client.state(makeLobbyView())
    client.close()
    client.emit(SocketEvent.RECONNECTING, encoder.encode("500"))
    expect(conn.status.value.type).toBe(ConnectionStatus.DISCONNECTED)
  })

  it("tries again with a fresh connection, back into the game it was in", () => {
    const { conn, client, clients } = connected()
    client.open()
    client.state(makeLobbyView({ code: roomCode("WXYZ") }))
    client.emit(SocketEvent.RECONNECT_FAILED)
    conn.rejoin()
    expect(conn.status.value.type).toBe(ConnectionStatus.CONNECTING)
    expect(decodeTicket(clients[1]!.tickets[0]!)).toMatchObject({
      entry: { type: GameEntryType.JOIN, code: "WXYZ" },
      name: "Alice"
    })
  })

  it("stays rejected, with the reason, when the close follows a rejection", () => {
    const { conn, client } = connected()
    client.open()
    client.emit(SocketEvent.KICKED, { code: 4003, reason: CloseReason.FULL })
    client.close()
    expect(conn.status.value.type).toBe(ConnectionStatus.REJECTED)
    expect(rejectionOf(conn)?.title).toBe("That game is full")
  })

  it("stays rejected if a retry follows the rejection", () => {
    const { conn, client } = connected()
    client.open()
    client.emit(SocketEvent.KICKED, { code: 4003, reason: CloseReason.FULL })
    client.close()
    client.emit(SocketEvent.RECONNECTING)
    expect(conn.status.value.type).toBe(ConnectionStatus.REJECTED)
    expect(rejectionOf(conn)?.title).toBe("That game is full")
  })

  it("is rejected when it gives up reconnecting, keeping an earlier reason", () => {
    const { conn, client } = connected()
    client.emit(SocketEvent.RECONNECT_FAILED)
    expect(conn.status.value.type).toBe(ConnectionStatus.REJECTED)
    expect(rejectionOf(conn)?.title).toBe("Lost the connection")

    const other = connected()
    other.client.emit(SocketEvent.KICKED, { code: 4003, reason: CloseReason.REMOVED })
    other.client.emit(SocketEvent.RECONNECT_FAILED)
    expect(rejectionOf(other.conn)?.action).toBe(RejectionAction.FORGET_SEAT)
  })

  it("is idle after disconnecting, unless it was rejected", () => {
    const { conn, client } = connected()
    client.open()
    conn.disconnect()
    expect(conn.status.value.type).toBe(ConnectionStatus.IDLE)

    const other = connected()
    other.client.emit(SocketEvent.KICKED, { code: 4003, reason: CloseReason.FINISHED })
    other.conn.disconnect()
    expect(other.conn.status.value.type).toBe(ConnectionStatus.REJECTED)
  })

  it("comes back to the same game, never hosting another", async () => {
    const { client } = connected()
    expect(await client.nextTicket()).toMatchObject({ entry: { type: GameEntryType.HOST } })
    expect(await client.nextTicket()).not.toHaveProperty("entry.code")
    client.open()
    client.state(makeLobbyView({ code: roomCode("WXYZ") }))
    expect(await client.nextTicket()).toMatchObject({
      entry: { type: GameEntryType.JOIN, code: "WXYZ" },
      name: "Alice"
    })
  })

  it("comes back as a spectator when it joined to watch", async () => {
    const { client } = connected({
      ...TICKET,
      entry: { type: GameEntryType.JOIN, code: roomCode("WXYZ"), role: Role.SPECTATOR }
    })
    client.open()
    client.state(makeLobbyView({ code: roomCode("WXYZ") }))
    expect(await client.nextTicket()).toMatchObject({
      entry: { type: GameEntryType.JOIN, code: "WXYZ", role: Role.SPECTATOR }
    })
  })

  it("comes back as a player to a game it hosted", async () => {
    const { client } = connected()
    client.open()
    client.state(makeLobbyView({ code: roomCode("WXYZ") }))
    expect(await client.nextTicket()).toMatchObject({ entry: { role: Role.PLAYER } })
  })

  it("reloads for the new build when the server says it is out of date, rejected only if it cannot", () => {
    vi.mocked(reloadForNewBuild).mockReturnValueOnce(true)
    const reloading = connected()
    reloading.client.emit(SocketEvent.KICKED, { code: 4003, reason: CloseReason.OUTDATED })
    expect(reloading.conn.status.value.type).toBe(ConnectionStatus.CONNECTING)

    vi.mocked(reloadForNewBuild).mockReturnValueOnce(false)
    const stuck = connected()
    stuck.client.emit(SocketEvent.KICKED, { code: 4003, reason: CloseReason.OUTDATED })
    expect(stuck.conn.status.value.type).toBe(ConnectionStatus.REJECTED)
  })

  it("tries again a moment after the server sheds it for sending too much, rejoining its game", async () => {
    vi.useFakeTimers()
    const { conn, client, clients } = connected()
    client.open()
    client.state(makeLobbyView({ code: roomCode("WXYZ") }))
    client.emit(SocketEvent.KICKED, { code: 4003, reason: "rate_limited" })
    expect(conn.status.value.type).not.toBe(ConnectionStatus.REJECTED)
    vi.advanceTimersByTime(1000)
    expect(clients).toHaveLength(2)
    expect(decodeTicket(clients[1]!.tickets[0]!)).toMatchObject({ entry: { type: GameEntryType.JOIN, code: "WXYZ" } })
  })

  it("leaves a connection refused for the network's rate to the client's own retries", () => {
    vi.useFakeTimers()
    const { conn, client, clients } = connected()
    client.emit(SocketEvent.KICKED, { code: 4005, reason: "rate_limited" })
    vi.advanceTimersByTime(5000)
    expect(clients).toHaveLength(1)
    expect(conn.status.value.type).toBe(ConnectionStatus.CONNECTING)
  })
})

describe("OnlineGameService view", () => {
  afterEach(() => vi.useRealTimers())

  it("shows each state, with the server's clock offset, and clears an old error", () => {
    vi.useFakeTimers({ now: 10_000 })
    const { conn, client } = connected()
    client.open()
    client.emit(ServerTopic.ERROR, encoder.encode(JSON.stringify({ message: "Too slow" })))
    expect(conn.lastError.value).toBe("Too slow")
    client.state(makeGuessingView({ serverTime: 12_500 }))
    expect(conn.view.value?.phase).toBe(Phase.GUESSING)
    expect(conn.clockOffset.value).toBe(2500)
    expect(conn.lastError.value).toBeUndefined()
  })

  const timedRound = (serverTime: number, index: number): GameView =>
    makeGuessingView({
      serverTime,
      round: { index, total: 5, question: makeQuestionView(), deadline: serverTime + 10_000 }
    })

  it("gives a round its full length after the device's clock is set mid-game", () => {
    vi.useFakeTimers({ now: 1_000_000 })
    const { conn, client, telemetry } = connected()
    client.open()
    client.state(makeLobbyView({ serverTime: 1_003_450 }))
    vi.advanceTimersByTime(30_000)
    vi.setSystemTime(Date.now() + 3440)
    client.state(timedRound(1_033_450, 0))
    expect(conn.timeUntil(1_043_450)).toBe(10_000)
    expect(telemetry.lastFields(WEB_LOG_CODES.clock.wallStepped)).toEqual({ stepMs: 3440 })
    expect(telemetry.codes()).not.toContain(WEB_LOG_CODES.clock.roundSeenLate)
  })

  it("times a round by the least delayed message, until a reconnect", () => {
    vi.useFakeTimers({ now: 10_000 })
    const { conn, client } = connected()
    client.open()
    client.state(makeLobbyView({ serverTime: 12_500 }))
    vi.advanceTimersByTime(10_000)
    client.state(makeLobbyView({ serverTime: 21_500 }))
    expect(conn.timeUntil(32_500)).toBe(10_000)

    client.close()
    client.open()
    client.state(makeLobbyView({ serverTime: 21_500 }))
    expect(conn.timeUntil(31_500)).toBe(10_000)
  })

  it("logs a timed round whose start came late, once", () => {
    vi.useFakeTimers({ now: 10_000 })
    const { client, telemetry } = connected()
    client.open()
    client.state(timedRound(10_000, 0))
    vi.advanceTimersByTime(20_000)
    client.state(timedRound(28_500, 1))
    client.state(timedRound(28_500, 1))
    const late = telemetry.entries.filter((entry) => entry.code === WEB_LOG_CODES.clock.roundSeenLate)
    expect(late.map((entry) => entry.fields)).toEqual([{ lateMs: 1500 }])
  })

  it("hands back your paint while guessing, but not paint from before a reconnect", () => {
    const paint = { cells: { "85283473fffffff": 1 } }
    const { conn, client } = connected()
    client.open()
    client.emit(ServerTopic.PAINT, encodePaint(paint))
    client.state(makeGuessingView())
    expect(viewIn(conn.view.value, Phase.GUESSING).you.paint).toEqual(decodePaint(encodePaint(paint)))

    client.close()
    client.open()
    client.state(makeGuessingView())
    expect(viewIn(conn.view.value, Phase.GUESSING).you.paint).toBeUndefined()
  })

  it("waits for its reveal before showing a reveal's state", () => {
    const reveal: RoundReveal = {
      index: 2,
      total: 5,
      question: makeQuestionView(),
      answer: { lat: 35, lon: 135.8 },
      place: placeId("kyoto"),
      label: "Kyoto",
      wiki: wikiTitle("Kyoto"),
      results: []
    }
    const at = (index: number): RevealGameView => makeRevealView({ reveal: { ...reveal, index, ready: [] } })
    const { conn, client } = connected()
    client.open()
    client.emit(ServerTopic.REVEAL, encoder.encode(JSON.stringify(revealMessage(reveal))))
    client.state(at(1))
    expect(conn.view.value).toBeUndefined()
    client.state(at(2))
    expect(viewIn(conn.view.value, Phase.REVEAL).reveal.label).toBe("Kyoto")
  })

  it("sends only while connected", () => {
    const { conn, client } = connected()
    conn.lock()
    conn.sendPaint({ cells: {} })
    expect(client.sent).toEqual([])
    client.open()
    conn.lock()
    conn.sendPaint({ cells: {} })
    expect(client.sent).toEqual([ClientTopic.LOCK, ClientTopic.PAINT])
  })

  it("sends each command under its own topic, with what it needs", () => {
    const { conn, client } = connected()
    client.open()
    const commands: [() => void, ClientTopic, unknown][] = [
      [() => conn.lock(), ClientTopic.LOCK, {}],
      [() => conn.unlock(), ClientTopic.UNLOCK, {}],
      [() => conn.ready(), ClientTopic.READY, {}],
      [() => conn.configure({ hints: 2 }), ClientTopic.CONFIGURE, { hints: 2 }],
      [() => conn.start(), ClientTopic.START, {}],
      [() => conn.next(), ClientTopic.NEXT, {}],
      [() => conn.again(), ClientTopic.AGAIN, {}],
      [() => conn.rename(playerName("Bea")), ClientTopic.RENAME, { name: "Bea" }],
      [() => conn.hint(HintAxis.LONGITUDE), ClientTopic.HINT, { axis: HintAxis.LONGITUDE }],
      [() => conn.kick(playerId("p2")), ClientTopic.KICK, { playerId: "p2" }],
      [() => conn.leave(), ClientTopic.LEAVE, {}],
      [() => conn.setRole(Role.SPECTATOR), ClientTopic.SET_ROLE, { role: Role.SPECTATOR }],
      [() => conn.makeHost(playerId("p2")), ClientTopic.MAKE_HOST, { playerId: "p2" }],
      [() => conn.end(), ClientTopic.END, {}]
    ]
    for (const [command] of commands) command()
    expect(client.sent).toEqual(commands.map(([, topic]) => topic))
    expect(client.bodies).toEqual(commands.map(([, , body]) => body))
  })
})

describe("OnlineGameService liveness", () => {
  afterEach(() => vi.useRealTimers())

  const inGame = (): { conn: OnlineGameService; client: FakeClient; clients: FakeClient[] } => {
    vi.useFakeTimers()
    const game = connected()
    game.client.open()
    game.client.state(makeLobbyView({ code: roomCode("WXYZ") }))
    return game
  }
  const pings = (client: FakeClient): number => client.sent.filter((message) => message === ClientTopic.PING).length

  it("pings now and then, and carries on while the server answers", () => {
    const { conn, client, clients } = inGame()
    vi.advanceTimersByTime(PING_EVERY)
    expect(pings(client)).toBe(1)
    client.emit(ServerTopic.PONG)
    vi.advanceTimersByTime(PING_EVERY)
    expect(pings(client)).toBe(2)
    expect(clients).toHaveLength(1)
    expect(conn.status.value.type).toBe(ConnectionStatus.CONNECTED)
  })

  it("takes a ping with no answer for a dead connection, and reconnects to its game", () => {
    const { conn, client, clients } = inGame()
    vi.advanceTimersByTime(PING_EVERY + PONG_WITHIN)
    expect(client.connected).toBe(false)
    expect(clients).toHaveLength(2)
    expect(conn.status.value.type).toBe(ConnectionStatus.CONNECTING)
    expect(decodeTicket(clients[1]!.tickets[0]!)).toMatchObject({ entry: { type: GameEntryType.JOIN, code: "WXYZ" } })
  })

  it("pings at once when the page or the network comes back", () => {
    const { client } = inGame()
    document.dispatchEvent(new Event("visibilitychange"))
    expect(pings(client)).toBe(1)
    client.emit(ServerTopic.PONG)
    window.dispatchEvent(new Event("online"))
    expect(pings(client)).toBe(2)
  })

  it("waits for an answer before pinging again", () => {
    const { client } = inGame()
    window.dispatchEvent(new Event("online"))
    window.dispatchEvent(new Event("online"))
    expect(pings(client)).toBe(1)
  })

  it("stops when the connection drops", () => {
    const { client, clients } = inGame()
    client.close()
    vi.advanceTimersByTime(PING_EVERY + PONG_WITHIN)
    window.dispatchEvent(new Event("online"))
    expect(pings(client)).toBe(0)
    expect(clients).toHaveLength(1)
  })

  it("stops when disconnected", () => {
    const { conn, client } = inGame()
    conn.disconnect()
    vi.advanceTimersByTime(PING_EVERY + PONG_WITHIN)
    window.dispatchEvent(new Event("online"))
    expect(pings(client)).toBe(0)
  })
})
