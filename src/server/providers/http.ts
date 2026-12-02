import "server-only";
import { ProviderError } from "./errors";

/** Bounds decoded response size as well as wall-clock duration. Never logs upstream bodies. */
export async function providerJson(url: string, init: RequestInit, signal: AbortSignal, limit = 300_000, timeoutMs = 25000): Promise<unknown> {
  const host = new URL(url).hostname;
  const service = ({"api.deepseek.com":"DeepSeek", "api.tavily.com":"Tavily", "restapi.amap.com":"高德", "api.unsplash.com":"Unsplash"} as Record<string,string>)[host] || "外部服务";
  try {
    const response = await fetch(url, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) });
    if (!response.ok) throw new ProviderError("UPSTREAM_ERROR", `${service} 暂时不可用（HTTP ${response.status}），请检查配置、配额后重试。`, 502);
    const reader = response.body?.getReader();
    if (!reader) throw new Error();
    const parts: Uint8Array[] = []; let size = 0;
    while (true) {
      const item = await reader.read(); if (item.done) break;
      size += item.value.byteLength;
      if (size > limit) { await reader.cancel(); throw new ProviderError("UPSTREAM_TOO_LARGE", "外部服务返回内容超出限制。", 502); }
      parts.push(item.value);
    }
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (signal.aborted || (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name))) throw new ProviderError("UPSTREAM_TIMEOUT", `${service} 请求超时，请重试。`, 504);
    if (error instanceof SyntaxError) throw new ProviderError("UPSTREAM_ERROR", `${service} 返回的数据格式异常，请稍后重试。`, 502);
    throw Object.assign(new ProviderError("UPSTREAM_ERROR", `${service} 连接失败，请检查服务器网络、DNS 或代理后重试。`, 502),{retryable:true});
  }
}
