import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { BaseMessage } from "langchain";
import type { Serialized } from "langchain/load/serializable";

type SendFn = (event: string, data: any) => void;

export class MyHandler extends BaseCallbackHandler {
  name = "agent-callback-handler";
  private send: SendFn;

  constructor(send: SendFn) {
    super();
    this.send = send;
  }

  handleChatModelStart(llm: Serialized, messages: BaseMessage[][]) {
    this.send("thinking", {
      message: "Agent is thinking...",
    });
  }

  handleToolStart(tool: Serialized, input: string) {
    this.send("tool_start", {
      tool: tool.name,
      message: "Executing tool",
    });
  }

  handleToolEnd(output: any) {
    this.send("tool_end", {
      message: "Tool response received",
    });
  }

  handleToolError(err: any) {
    this.send("tool_error", {
      message: "Error executing tool",
      error: String(err),
    });
  }

  handleError(error: Error) {
    this.send("error", {
      message: error.message,
    });
  }
}
