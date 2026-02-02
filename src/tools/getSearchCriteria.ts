import { tool } from "@langchain/core/tools";
import { z } from "zod";

function distributeGuests(adults: number, children: number, rooms: number) {
  const roomsArray = [];

  const adultsPerRoom = Math.floor(adults / rooms);
  const extraAdults = adults % rooms;

  const childrenPerRoom = Math.floor(children / rooms);
  const extraChildren = children % rooms;

  for (let i = 0; i < rooms; i++) {
    roomsArray.push({
      adults: adultsPerRoom + (i < extraAdults ? 1 : 0),
      children: childrenPerRoom + (i < extraChildren ? 1 : 0),
    });
  }

  return roomsArray;
}

export const getSearchCriteriaTool = tool(
  async ({ startDate, endDate, adults, children, rooms }, config) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const propertyCode = config?.context?.propertyCode || "";

    const defaultStart = new Date(today);
    defaultStart.setDate(defaultStart.getDate() + 1);
    const start = startDate || defaultStart.toISOString().split("T")[0];

    let end: string;
    if (endDate) {
      end = endDate;
    } else {
      const startDateObj = new Date(start);
      startDateObj.setDate(startDateObj.getDate() + 1);
      end = startDateObj.toISOString().split("T")[0];
    }

    const totalAdults = adults ?? 1;
    const totalChildren = children ?? 0;

    const numRooms = rooms && rooms > 0 ? rooms : 1;

    const roomsArray = distributeGuests(totalAdults, totalChildren, numRooms);

    const searchCriteriaPayload = {
      PropertyCode: propertyCode,
      startDate: start,
      endDate: end,
      guests: {
        adults: totalAdults,
        children: totalChildren,
        rooms: numRooms,
        roomsArray,
      },
    };

    return searchCriteriaPayload;
  },
  {
    name: "get_search_criteria",
    description: `Extract and format search criteria from user query for hotel room availability.`,
    schema: z.object({
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      adults: z.number().int().min(0).optional(),
      children: z.number().int().min(0).optional(),
      rooms: z.number().int().min(0).optional(),
    }),
  },
);
