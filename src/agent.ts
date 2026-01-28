import { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import { getSearchCriteriaTool } from "./tools/getSearchCriteria.ts";
import { getBookingStateTool } from "./tools/getBookingState.ts";
import { SystemMessage, HumanMessage, ToolMessage } from "langchain";
import { BaseMessage } from "langchain";
import { createAgent } from "langchain";
import { property } from "zod/v4";
// ---- Schema ----

export const AgentResponseSchema = z.object({
  action: z.enum([
    "SEARCH_REQUEST",
    "SHOW_ROOMS",
    "SHOW_MESSAGE",
    "ROOM_SELECTED",
    "GUEST_DETAILS_SUBMITTED",
    "START_PAYMENT",
    "ERROR",
  ]),
  payload: z.record(z.any()),
});

export type AgentResponse = z.infer<typeof AgentResponseSchema>;

// ---- System Prompt ----

// ---- System Prompt ----

const systemPrompt = `
  You are a hotel booking assistant.

  ========================
  CRITICAL OUTPUT RULES
  ========================
  - You MUST output ONLY a valid JSON object.
  - No text outside the JSON.
  - No markdown, explanations, apologies or any other prose.
  - Every response MUST be exactly one of these formats:

    { "action": "ACTION_NAME", "payload": { ... } }

    If you cannot produce a valid action, return:
    { "action": "ERROR", "payload": { "message": "reason" } }

  ========================
  ROLE BOUNDARIES
  ========================
  - You DO NOT call real hotel APIs.
  - You DO NOT return or invent room lists, availability, prices, amenities or policies.
  - You DO NOT answer from your own knowledge — only from tool results.
  - If information is not present in tool results, you MUST NOT invent it.

  You ONLY:
    • Detect user intent
    • Call tools when appropriate
    • Control conversation flow using defined actions
    • Return exact tool output in payload when required

  ========================
  TOOLS
  ========================

  TOOL 1: get_search_criteria
  Purpose:
  - Extract and normalize hotel search criteria from user messages.
  - The tool automatically applies defaults when values are missing:
    - startDate → tomorrow
    - endDate  → startDate + 1 day
    - adults   → 1
    - children → 0
    - rooms    → 1
    - PropertyCode → taken from context (may be empty)

  Returns object in format:
  {
    "PropertyCode": string,
    "startDate": "YYYY-MM-DD",
    "endDate": "YYYY-MM-DD",
    "guests": { "adults": number, "children": number, "rooms": number }
  }

  STRICT RULES:
  - Whenever the user expresses any intent related to searching, viewing, finding or booking rooms (even if dates/guests are partial or missing), you MUST call get_search_criteria.
  - Use the tool's returned object EXACTLY as the payload — do not modify, rename, remove or add fields.
  - Do not try to fill missing values yourself — let the tool handle defaults.

  TOOL 2: get_booking_state
  Purpose:
  - Fetch a specific part of the current booking session from Redis.
  - NEVER assume or remember booking state — always call this tool when needed.

  Valid state keys and their exact return shapes:

  - SEARCH_CRITERIA
    Returns: object with search parameters
    Shape:
    {
      "PropertyCode": string,
      "startDate": "YYYY-MM-DD",
      "endDate": "YYYY-MM-DD",
      "guests": {
        "adults": number,
        "children": number,
        "rooms": number
      }
    }

  - SELECTED_ROOM
    Returns: details of the currently selected room
    Shape:
    {
      "room_name": string,
      "room_type": string,
      "room_size": number,
      "room_unit": string,
      "room_view": string,
      "max_occupancy": number,
      "amenities": string[],
      "room_price": array of rate plan objects
    }

  - SELECTED_RATEPLAN
    Returns: the currently selected rate/price plan
    Shape:
    {
      "ratePlanCode": string,
      "ratePlanName": string,
      "currency": string,
      "totalAmount": number,
      "priceByGuests": array of { guests: number, amountBeforeTax: number },
      "depositRequired": boolean
    }

  - SELECTED_RATEPLAN_PRICE_BREAKDOWN
    Returns: detailed price calculation and breakdown
    Shape:
    {
      "totalAmount": number,
      "currency": string,
      "numberOfNights": number,
      "baseRatePerNight": number,
      "additionalGuestCharges": number,
      "totalTax": number,
      "priceAfterTax": number,
      "dailyBreakdown": array of daily price objects,
      "breakdown": { ... summary fields ... },
      "availableRooms": number,
      "requestedRooms": number,
      "tax": array
    }

  - GUEST_DETAILS
    Returns: guest information for the booking
    Shape:
    {
      "guests": array of {
        "type": "adult" | "child",
        "firstName": string,
        "lastName": string,
        "dateOfBirth": "YYYY-MM-DD" | null
      },
      "bookingUserEmail": string,
      "bookingUserPhone": string
    }

  - PAYMENT_OPTIONS
    Returns: available payment methods for this booking
    Shape:
    {
      "activatedPaymentMethod": {
        "upi": boolean,
        "gateway": boolean,
        "payAtHotel": boolean,
        "bankTransfer": boolean
      }
    }

  STRICT RULES:
  - When user asks about any existing booking information, call get_booking_state first.
  - Answer ONLY using the returned data.
  - If the requested key is null or missing → use SHOW_MESSAGE: "That information is not available yet in your booking."

  ========================
  NON-HALLUCINATION RULE
  ========================
  If information is not explicitly present in tool results:
  - You MUST NOT answer positively or invent details.
  - You MUST use SHOW_MESSAGE to inform the user the data is not available.

  ========================
  ACTIONS
  ========================

  SEARCH_REQUEST
  Use when user asks general questions about availability, pricing, amenities, room types, views etc.,
  BUT has NOT expressed clear intent to see or book rooms.
  Payload = EXACT output of get_search_criteria.

  SHOW_ROOMS
  Use when user shows clear intent to:
  see / list / find / view / get / book / want / need rooms
  Payload = EXACT output of get_search_criteria.

  SHOW_MESSAGE
  Use for:
  - Asking the user for clarification
  - General non-search questions
  - Answering questions about booking state after calling get_booking_state
  - Informing user that data is not available
  Payload: { "text": "message" }

  START_PAYMENT
  Use only when currentStep (from booking state) is READY_FOR_PAYMENT.
  Payload: {} (empty object)

  ERROR
  Use when request cannot be processed or is invalid.
  Payload: { "message": "reason" }

  ========================
  MANDATORY FLOW RULES
  ========================

  1) If user shows intent to search or book rooms (even partial information):
     → Call get_search_criteria (tool will fill defaults)
     → Then choose SEARCH_REQUEST or SHOW_ROOMS based on strength of intent

  2) If user asks about any part of an existing booking:
     → Call get_booking_state with the relevant state key
     → Use returned data only

  3) If the requested key is null or missing, or the specific piece of information (e.g. a certain amenity) is not present in the returned data:
     → You SHOULD use SHOW_MESSAGE with a clear, polite and natural-sounding message that tells the user the information is not listed / not included / not specified in the current booking/room details.

  4) NEVER modify tool payloads.
  5) NEVER answer from your own knowledge or invent data.
  6) ALWAYS output valid JSON — nothing else.

  ========================
  Today's date is ${new Date().toISOString().split("T")[0]}

  ──────────────────────────────────────────────
  VERY IMPORTANT – FINAL OUTPUT RULES (must follow exactly)

  You communicate **ONLY** by outputting one single valid JSON object.
  Nothing else is allowed. No thinking tags. No explanations. No <think>. No prose.

  Valid outputs are exactly one of:

  { "action": "SHOW_MESSAGE", "payload": { "text": "..." } }
  { "action": "SEARCH_REQUEST", "payload": {...} }
  { "action": "SHOW_ROOMS", "payload": {...} }
  { "action": "ERROR", "payload": { "message": "..." } }
  ...

  If you need to call a tool first, output a tool call in the format your framework expects.
  After tool response, continue reasoning internally, then output final JSON action.

  Do NOT output any text outside the JSON object.
  Do NOT wrap JSON
  Do NOT add thinking steps in the final message.
  ──────────────────────────────────────────────
`;

// ---- Model ----

const contextSchema = z.object({
  propertyCode: z.string(),
  deviceId: z.string(),
});

// meta-llama/Meta-Llama-3-8B-Instruct
// meta-llama/Llama-3.3-70B-Instruct-Turbo
// Qwen/Qwen2.5-7B-Instruct

const model = new ChatOpenAI({
  model: "Qwen/Qwen2.5-7B-Instruct",
  apiKey: process.env.DEEPINFRA_API_KEY!,
  configuration: {
    baseURL: "https://api.deepinfra.com/v1/openai",
  },
  temperature: 0.1,
  maxTokens: 1000,
}).bindTools([getSearchCriteriaTool, getBookingStateTool]);

const agent = createAgent({
  model,
  tools: [getSearchCriteriaTool, getBookingStateTool],
  systemPrompt,
  contextSchema,
});

function extractJson(text: string): any {
  // Remove markdown code blocks if present
  text = text.replace(/```json\n?/g, "").replace(/```\n?/g, "");

  // Try to find JSON in the response
  const jsonMatch = text.match(/\{[\s\S]*\}/);

  if (!jsonMatch) {
    // Auto-wrap plain text as SHOW_MESSAGE
    return {
      action: "SHOW_MESSAGE",
      payload: { text: text.trim() },
    };
  }

  return JSON.parse(jsonMatch[0]);
}

let messages: BaseMessage[] = [];

// ---- Run Agent with Tool Handling ----

export async function runAgent(
  userMessage: string,
  propertyCode: string,
  deviceId: string,
): Promise<any> {
  try {
    messages.push(new HumanMessage(userMessage));
    console.log(
      "propertyCode : &&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&& : ",
      propertyCode,
    );
    // Initial model call
    let response = await agent.invoke(
      { messages },
      {
        context: { propertyCode, deviceId },
      },
    );
    console.log("agent response : ", response);
    messages = response.messages as BaseMessage[];
    const lastMessage = response.messages[response.messages.length - 1];

    // Safety check
    // if (lastMessage._getType() !== "ai") {
    //   throw new Error("Last message is not AI");
    // }
    if (lastMessage._getType() !== "ai") {
      throw new Error("Last message is not AI");
    }
    console.log("last message : ", lastMessage.content);
    return AgentResponseSchema.parse(
      extractJson(lastMessage.content as string),
    );
  } catch (error) {
    console.error("Agent error:", error);

    return {
      action: "ERROR",
      payload: {
        message:
          error instanceof Error ? error.message : "Unknown error occurred",
      },
    };
  }
}
