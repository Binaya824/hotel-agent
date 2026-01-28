import { tool } from "@langchain/core/tools";
import { z } from "zod";

export const getSearchCriteriaTool = tool(
  async ({ startDate, endDate, adults, children, rooms }, config) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0); // Normalize to start of day

    // Get propertyCode from context
    const propertyCode = config?.context?.propertyCode || "";
    console.log("propertycode from the context : ", propertyCode);

    // Default startDate: tomorrow
    const defaultStart = new Date(today);
    defaultStart.setDate(defaultStart.getDate() + 1);
    const start = startDate || defaultStart.toISOString().split("T")[0];

    // Default endDate: day after startDate
    let end: string;
    if (endDate) {
      end = endDate;
    } else {
      const startDateObj = new Date(start);
      const defaultEnd = new Date(startDateObj);
      defaultEnd.setDate(defaultEnd.getDate() + 1);
      end = defaultEnd.toISOString().split("T")[0];
    }

    // Default values with proper handling
    const totalAdults = adults ?? 1;
    const totalChildren = children ?? 0;
    const totalGuests = totalAdults + totalChildren;

    // Calculate rooms: default to 1, or estimate based on guests (max 3 per room)
    let numRooms: number;
    if (rooms !== undefined && rooms > 0) {
      numRooms = rooms;
    } else {
      numRooms = 1;
    }

    const searchCriteriaPayload = {
      PropertyCode: propertyCode,
      startDate: start,
      endDate: end,
      guests: {
        adults: totalAdults,
        children: totalChildren,
        rooms: numRooms,
      },
    };
    console.log("searchCriteriaPayload : ", searchCriteriaPayload);
    return searchCriteriaPayload;
  },
  {
    name: "get_search_criteria",
    description: `Extract and format search criteria from user query for hotel room availability.
    - Extracts check-in/check-out dates
    - Counts adults and children
    - Calculates required number of rooms
    - Distributes guests across rooms`,
    schema: z.object({
      startDate: z
        .string()
        .optional()
        .describe("Check-in date in YYYY-MM-DD format"),
      endDate: z
        .string()
        .optional()
        .describe("Check-out date in YYYY-MM-DD format"),
      adults: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Total number of adults"),
      children: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Total number of children"),
      rooms: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Number of rooms requested"),
    }),
  },
);
