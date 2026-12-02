import "server-only";
import { z } from "zod";
import { safeUrlSchema, type Evidence } from "@/shared/planning";
import { providerJson } from "./http";
import { ProviderError } from "./deepseek";

const resultSchema = z.object({ title: z.string(), url: safeUrlSchema, content: z.string() });
export async function searchTravel(query: string, signal: AbortSignal): Promise<Omit<Evidence, "id">[]> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) throw new ProviderError("NOT_CONFIGURED", "请在服务端配置 Tavily 联网搜索 API Key。", 503);
  const raw = await providerJson("https://api.tavily.com/search", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ query, search_depth: "basic", max_results: 5, include_answer: false, include_raw_content: false }),
  }, signal);
  const parsed = z.object({ results: z.array(z.unknown()).max(20) }).safeParse(raw);
  if (!parsed.success) throw new ProviderError("INVALID_SEARCH_OUTPUT", "搜索服务返回格式错误。", 502);
  const retrievedAt = new Date().toISOString();
  return parsed.data.results.flatMap(item => {
    const result = resultSchema.safeParse(item);
    if (!result.success || !result.data.title.trim() || !result.data.content.trim()) return [];
    return [{ title: result.data.title.slice(0, 300), url: result.data.url, snippet: result.data.content.slice(0, 1500), retrievedAt, provider: "tavily" as const }];
  });
}
