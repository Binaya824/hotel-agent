import { Redis } from "ioredis";
import { BaseMessage } from "langchain";

export async function loadMemory(
  redis: Redis,
  deviceId: string,
): Promise<BaseMessage[]> {
  let memory: BaseMessage[] = [];
  let temp = await redis.get(`agent:memory:${deviceId}`);
  if (!temp) {
    await redis.set(
      `agent:memory:${deviceId}`,
      JSON.stringify(memory),
      "EX",
      7200,
    );
  } else {
    memory = JSON.parse(temp) as BaseMessage[];
  }
  return memory;
}

export async function updateMemory(
  redis: Redis,
  deviceId: string,
  array: BaseMessage[],
): Promise<void> {
  await redis.set(
    `agent:memory:${deviceId}`,
    JSON.stringify(array),
    "EX",
    7200,
  );
}

export async function resetMemory(
  redis: Redis,
  deviceId: string,
): Promise<void> {
  await redis.set(`agent:memory:${deviceId}`, JSON.stringify([]), "EX", 7200);
}
