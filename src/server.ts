import express from "express";
import cors from "cors";
import "dotenv/config";
import { runAgent } from "./agent.ts";
import { redis } from "./redis.ts";

const app = express();
app.use(cors());
app.use(express.json());

// ---- Chat API ----

app.post("/chat", async (req, res) => {
  try {
    const { message, propertyCode, deviceId } = req.body;

    if (!message || typeof message !== "string") {
      return res.status(400).json({
        action: "ERROR",
        payload: { message: "Invalid message" },
      });
    }

    const agentResponse = await runAgent(message, propertyCode, deviceId);

    // Always return structured action
    res.json(agentResponse);
  } catch (err) {
    console.error("Agent error:", err);

    res.status(500).json({
      action: "ERROR",
      payload: { message: "Internal server error" },
    });
  }
});

app.post("/booking/state", async (req, res) => {
  try {
    const { deviceId, state, payload } = req.body;

    if (!deviceId || !state || typeof state !== "string") {
      return res
        .status(400)
        .json({ success: false, message: "Invalid payload" });
    }

    const key = `booking:session:${deviceId}`;

    // Load existing session if present
    const existingRaw = await redis.get(key);
    let existing = existingRaw ? JSON.parse(existingRaw) : {};

    // Merge new state
    const updated = {
      ...existing,
      [state]: payload,
      updatedAt: new Date().toISOString(),
    };

    // If new session
    if (!existing.createdAt) {
      updated.createdAt = new Date().toISOString();
    }

    await redis.set(key, JSON.stringify(updated), "EX", 3600); // 1 hour TTL

    res.json({ success: true });
  } catch (err) {
    console.error("Booking state error:", err);
    res.status(500).json({ success: false });
  }
});

// ---- Start Server ----

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Agent server running on http://localhost:${PORT}`);
});
