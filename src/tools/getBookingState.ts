import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { redis } from "../redis.ts";
import { loadBookingState } from "../utils/bookingState.ts";

export const getBookingStateTool = tool(
  async ({ state }, config) => {
    const deviceId = config.context.deviceId;

    if (!deviceId) throw new Error("Missing deviceId in context");

    const bookingState = await loadBookingState(redis, deviceId);
    console.log("booking State: ***********************", bookingState);

    if (!bookingState) return null;

    // Return only requested part
    return bookingState[state] ?? null;
  },
  {
    name: "get_booking_state",
    description: `
Get a specific section of booking session state from Redis.

Valid state values:
- SEARCH_CRITERIA
- SELECTED_ROOM
- SELECTED_RATEPLAN
- SELECTED_RATEPLAN_PRICE_BREAKDOWN
- GUEST_DETAILS
- PAYMENT_OPTIONS
`,
    schema: z.object({
      state: z.enum([
        "SEARCH_CRITERIA",
        "SELECTED_ROOM",
        "SELECTED_RATEPLAN",
        "SELECTED_RATEPLAN_PRICE_BREAKDOWN",
        "GUEST_DETAILS",
        "PAYMENT_OPTIONS",
      ]),
    }),
  },
);
