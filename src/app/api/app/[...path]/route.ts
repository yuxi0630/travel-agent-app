import { requireUser } from "@/server/auth/session";
import { readJson, RequestError } from "@/server/http/request";
import { limit } from "@/server/http/limit";
import { publicError } from "@/server/http/public-error";
import { handlePublicAccount } from "@/server/http/app/public-account";
import { handleAccount } from "@/server/http/app/account";
import { handlePlans } from "@/server/http/app/plans";
export const runtime = "nodejs";
export const maxDuration = 300;
type Context = { params: Promise<{ path: string[] }> };
async function route(request: Request, context: Context) {
 const requestId = crypto.randomUUID();
 const respond = (data: unknown) => Response.json({ ok: true, data, requestId }, { headers: { "Cache-Control": "no-store" } });
 const signal = AbortSignal.any([request.signal, AbortSignal.timeout(240000)]);
 try {
  const path = (await context.params).path;
  const body = request.method === "GET" ? null : await readJson(request, 800000);
  const input = { request, requestId, path, action: path.join("/"), method: request.method, body, signal, respond };
  const publicResponse = await handlePublicAccount(input);
  if (publicResponse) return publicResponse;
  const user = await requireUser();
  limit(`user:${user.id}`, 100);
  const authenticated = { ...input, user };
  const response = await handleAccount(authenticated) ?? await handlePlans(authenticated);
  if (response) return response;
  throw new RequestError("NOT_FOUND", "接口不存在。", 404);
 } catch (error) {
  const { code, message, status } = publicError(error, signal);
  return Response.json({ ok: false, error: { code, message }, requestId }, { status, headers: { "Cache-Control": "no-store" } });
 }
}
export const GET = route;
export const POST = route;
export const PUT = route;
export const PATCH = route;
export const DELETE = route;
