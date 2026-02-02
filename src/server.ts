import express from "express";
import cors from "cors";
import "dotenv/config";
import { runAgent } from "./agent.ts";
import { redis } from "./redis.ts";
import compression from "compression";

const app = express();
app.use(cors());
app.use(express.json());

// Disable all buffering globally
app.use((req, res, next) => {
  res.set({
    "X-Accel-Buffering": "no",
    "Cache-Control": "no-cache, no-transform",
  });
  next();
});

app.post("/chat", async (req, res) => {
  let isProcessing = true;
  let cleanedUp = false;

  // ---- SSE headers (must be first) ----
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
    "Transfer-Encoding": "chunked",
  });

  const send = (event: string, data: any) => {
    if (cleanedUp) {
      console.log("⚠️ Attempted to send after cleanup:", event);
      return;
    }
    const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    console.log("📤 Sending SSE:", event, data);
    try {
      res.write(message);
      console.log("✅ Write successful");
    } catch (err) {
      console.error("❌ Write failed:", err);
    }
  };

  // Send initial connection event
  send("connected", { status: "Connection established" });

  const heartbeat = setInterval(() => {
    console.log("💓 Heartbeat");
    send("ping", { timestamp: Date.now() });
  }, 15000);

  const cleanup = () => {
    if (cleanedUp) {
      console.log("⚠️ Cleanup already called, skipping");
      return;
    }
    console.log("🧹 Cleanup called");
    cleanedUp = true;
    clearInterval(heartbeat);
    if (!res.writableEnded) {
      res.end();
    }
  };

  // Only cleanup if we're not processing
  req.on("close", () => {
    console.log("🔌 Client connection closed");
    if (!isProcessing) {
      console.log("✅ Not processing, cleaning up");
      cleanup();
    } else {
      console.log("⏳ Still processing, will cleanup after done");
    }
  });

  try {
    const { message, propertyCode, deviceId } = req.body;

    console.log("📥 Received:", { message, propertyCode, deviceId });

    // ---- VALIDATION ERRORS (SSE) ----
    if (!message || typeof message !== "string") {
      console.log("❌ Invalid message");
      send("error", {
        code: "INVALID_MESSAGE",
        message: "Message is required and must be a string",
      });
      isProcessing = false;
      return cleanup();
    }

    if (!propertyCode || typeof propertyCode !== "string") {
      console.log("❌ Invalid propertyCode");
      send("error", {
        code: "MISSING_PROPERTY_CODE",
        message: "propertyCode is required",
      });
      isProcessing = false;
      return cleanup();
    }

    if (!deviceId || typeof deviceId !== "string") {
      console.log("❌ Invalid deviceId");
      send("error", {
        code: "MISSING_DEVICE_ID",
        message: "deviceId is required",
      });
      isProcessing = false;
      return cleanup();
    }

    console.log("✅ Validation passed, calling runAgent...");

    const agentResponse = await runAgent({
      message,
      propertyCode,
      deviceId,
      callback: send,
    });

    console.log("✅ runAgent completed:", agentResponse);

    // ---- FINAL SUCCESS ----
    send("done", {
      success: true,
      data: agentResponse,
    });

    isProcessing = false;
    console.log("⏳ Waiting before cleanup...");
    // Give time for the last message to be sent
    await new Promise((resolve) => setTimeout(resolve, 100));

    cleanup();
  } catch (err) {
    console.error("❌ Chat SSE error:", err);
    send("error", {
      code: "INTERNAL_SERVER_ERROR",
      message: "Something went wrong while processing your request",
    });
    isProcessing = false;
    cleanup();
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

    res.status(200).json({ success: true });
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
