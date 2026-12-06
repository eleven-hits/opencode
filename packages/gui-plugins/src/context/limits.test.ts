import { describe, expect, test } from "bun:test"
import { claudeLimits, type Step } from "./limits"

const now = 1_000_000_000_000

const info = {
  rateLimitType: "five_hour",
  unifiedWindows: {
    five_hour: { utilization: 0.05, resetsAt: now / 1000 + 3600 },
    seven_day: { utilization: 0.4, resetsAt: now / 1000 + 86400 },
  },
}

const claude = (rateLimit?: Step["native"]): Step => ({
  type: "assistant",
  model: { providerID: "claude-agent" },
  native: rateLimit ? { rateLimit } : undefined,
})

describe("claudeLimits", () => {
  test("reads both windows from the newest Claude Agent step", () => {
    expect(claudeLimits([claude(info)], now)).toEqual({
      fiveHour: { used: 5, resetsAt: now + 3_600_000 },
      sevenDay: { used: 40, resetsAt: now + 86_400_000 },
    })
  })

  // Captured from a real Claude Agent step stored by the server.
  test("reads the rate limit as the server stores it", () => {
    const stored = {
      status: "allowed",
      resetsAt: 1796602200,
      rateLimitType: "five_hour",
      overageStatus: "rejected",
      isUsingOverage: false,
      unifiedWindows: {
        five_hour: { utilization: 0.06, resetsAt: 1796602200, status: "allowed" },
        seven_day: { utilization: 0.01, resetsAt: 1796756400, status: "allowed" },
      },
    }

    expect(claudeLimits([claude(stored)], 1796586547090)).toEqual({
      fiveHour: { used: 6, resetsAt: 1796602200000 },
      sevenDay: { used: 1, resetsAt: 1796756400000 },
    })
  })

  test("falls back to the event's own window", () => {
    const own = { rateLimitType: "seven_day", utilization: 0.1, resetsAt: now / 1000 + 60 }

    expect(claudeLimits([claude(own)], now)).toEqual({
      fiveHour: undefined,
      sevenDay: { used: 10, resetsAt: now + 60_000 },
    })
  })

  test("is undefined for other providers and steps without limits", () => {
    const other: Step = { type: "assistant", model: { providerID: "openai" }, native: { rateLimit: info } }

    expect(claudeLimits([other], now)).toBeUndefined()
    expect(claudeLimits([claude()], now)).toBeUndefined()
    expect(claudeLimits([], now)).toBeUndefined()
  })

  test("drops a window that already reset", () => {
    expect(claudeLimits([claude(info)], now + 7_200_000)?.fiveHour).toBeUndefined()
    expect(claudeLimits([claude(info)], now + 7_200_000)?.sevenDay?.used).toBe(40)
  })
})
