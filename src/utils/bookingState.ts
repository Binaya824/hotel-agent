import { Redis } from "ioredis";

export async function loadBookingState(redis: Redis, deviceId: string) {
  const raw = await redis.get(`booking:session:${deviceId}`);
  console.log(`booking:session:${deviceId}`, "raw: @@@@@@@@@@@@@", raw);
  return raw ? JSON.parse(raw) : null;
}
