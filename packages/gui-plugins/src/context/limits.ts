import { Option, Schema } from "effect"

export type LimitWindow = { used: number; resetsAt: number }

export type ClaudeLimits = { fiveHour?: LimitWindow; sevenDay?: LimitWindow }

const Window = Schema.Struct({ utilization: Schema.Number, resetsAt: Schema.Number })

// The rate limit Claude Agent attaches to a step: its own window, plus every plan window it knows about.
const RateLimit = Schema.Struct({
  rateLimitType: Schema.optional(Schema.String),
  utilization: Schema.optional(Schema.Number),
  resetsAt: Schema.optional(Schema.Number),
  unifiedWindows: Schema.optional(
    Schema.Struct({ five_hour: Schema.optional(Window), seven_day: Schema.optional(Window) }),
  ),
})

// The provider's metadata is stored on the step as is, so the rate limit sits directly under `native`.
const Native = Schema.Struct({ rateLimit: RateLimit })

const decodeNative = Schema.decodeUnknownOption(Native)

type RateLimit = typeof RateLimit.Type

/** The part of a session message this reads; every assistant message fits it. */
export type Step = { readonly type: string; readonly model?: { readonly providerID: string }; readonly native?: object }

function window(info: RateLimit, name: "five_hour" | "seven_day", now: number): LimitWindow | undefined {
  const own = info.rateLimitType === name ? info : undefined
  const utilization = info.unifiedWindows?.[name]?.utilization ?? own?.utilization
  const seconds = info.unifiedWindows?.[name]?.resetsAt ?? own?.resetsAt

  if (utilization === undefined || seconds === undefined) return

  const resetsAt = seconds * 1000

  // A window that already reset has no usage to report until the next Claude turn reads a new one.
  if (resetsAt <= now) return

  return { used: Math.round(utilization * 100), resetsAt }
}

/** Plan usage Claude Agent attached to the newest step of the session; undefined for any other provider. */
export function claudeLimits(messages: ReadonlyArray<Step>, now: number): ClaudeLimits | undefined {
  for (const message of messages.toReversed()) {
    if (message.type !== "assistant") continue

    // The session's current provider decides: after switching away from Claude Agent its old limits are not shown.
    if (message.model?.providerID !== "claude-agent") return

    const native = decodeNative(message.native)

    if (Option.isNone(native)) continue

    const info = native.value.rateLimit
    const fiveHour = window(info, "five_hour", now)
    const sevenDay = window(info, "seven_day", now)

    if (fiveHour || sevenDay) return { fiveHour, sevenDay }
  }
}
