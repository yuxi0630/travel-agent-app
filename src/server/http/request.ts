import "server-only";
export class RequestError extends Error {
  constructor(public code: string, message: string, public status: number) { super(message); }
}
export async function readJson(request: Request, limit = 100_000): Promise<unknown> {
  const origin = request.headers.get("origin");
  // Next may construct request.url with localhost even when Host is 127.0.0.1.
  // Browser-controlled Host is authoritative; never trust X-Forwarded-Host from clients.
  if (origin) {
    let valid = false;
    try { const parsed = new URL(origin); valid = ["http:","https:"].includes(parsed.protocol) && parsed.host === (request.headers.get("host") || new URL(request.url).host); } catch { /* invalid Origin */ }
    if (!valid) throw new RequestError("FORBIDDEN", "不允许跨站请求。", 403);
  }
  if (request.headers.get("sec-fetch-site") === "cross-site") throw new RequestError("FORBIDDEN", "不允许跨站请求。", 403);
  if (!request.headers.get("content-type")?.includes("application/json")) throw new RequestError("INVALID_CONTENT_TYPE", "请发送 JSON 数据。", 415);
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError("INVALID_INPUT", "请求不能为空。", 400);
  const parts: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw new RequestError("PAYLOAD_TOO_LARGE", "输入内容过长。", 413); }
      parts.push(value);
    }
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch (e) {
    if (e instanceof RequestError) throw e;
    throw new RequestError("INVALID_INPUT", "JSON 格式错误。", 400);
  }
}
