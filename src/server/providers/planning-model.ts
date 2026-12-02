import "server-only";
import { z } from "zod";
import { providerJson } from "./http";
import { ProviderError } from "./deepseek";

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type Message = { role: "system" | "user" | "assistant" | "tool"; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string };
const responseSchema = z.object({ choices: z.array(z.object({
  finish_reason: z.string(),
  message: z.object({ content: z.string().nullable(), tool_calls: z.array(z.object({ id: z.string().min(1).max(100), type: z.literal("function"), function: z.object({ name: z.string().max(100), arguments: z.string().max(2000) }) })).max(10).optional() }),
})).min(1) });
const searchTool = { type: "function", function: { name: "search_travel_info", description: "搜索目的地景点、开放信息及旅行建议，返回附来源的摘要。", parameters: { type: "object", properties: { query: { type: "string", description: "包含目的地和具体信息需求的查询" } }, required: ["query"], additionalProperties: false } } };

export async function planningModel(messages: Message[], searchEnabled: boolean, signal: AbortSignal): Promise<Message> {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) throw new ProviderError("NOT_CONFIGURED", "请在服务端配置 DeepSeek API Key。", 503);
  const raw = await providerJson("https://api.deepseek.com/chat/completions", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: process.env.DEEPSEEK_MODEL || "deepseek-chat", messages, temperature: 0,
      ...(searchEnabled ? { tools: [searchTool], tool_choice: "auto", max_tokens: 8192 } : { response_format: { type: "json_object" }, max_tokens: 32768 }),
      thinking: { type: "disabled" },
    }),
  }, signal, 1_000_000, 120000);
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success) throw new ProviderError("INVALID_MODEL_OUTPUT", "AI 返回的数据格式错误。", 502);
  const choice = parsed.data.choices[0];
  if (choice.finish_reason === "length") throw new ProviderError("MODEL_OUTPUT_TRUNCATED", "AI 输出仍超出长度上限，请稍后重试。", 502);
  if (!searchEnabled && choice.message.tool_calls?.length) throw new ProviderError("UNEXPECTED_TOOL_CALL", "非搜索阶段不允许调用工具。", 502);
  return { role: "assistant", ...choice.message };
}
