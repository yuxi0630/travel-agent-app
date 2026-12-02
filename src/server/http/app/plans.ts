import { ownedPlan, savePlan } from "@/server/repositories/plan-repository";
import { summarizePlan } from "@/shared/plan-summary";
import { taxiCountFor } from "@/shared/costs";
import { z } from "zod";
import { listRecords, deleteRecord } from "@/server/storage/store";
import { RequestError } from "@/server/http/request";
import { limit } from "@/server/http/limit";
import { requirementsSchema, transportModeSchema } from "@/shared/contracts";
import { daysSchema, routePreferencesSchema, type SavedPlan } from "@/shared/app";
import { planTrip } from "@/server/workflow/plan";
import { normalizeDays, confirmStopPlace } from "@/server/services/plans";
import { searchPlaceCandidates } from "@/server/providers/amap";
import { chatWithPlan } from "@/server/services/chat";
import { finalizePlan } from "@/server/services/finalize-plan";
import { chatStreamResponse } from "@/server/http/chat-stream";
import { buildRouteMap, renderRouteMap } from "@/server/maps/route-map";
import type { AuthenticatedContext } from "./context";
const versionSchema = z.number().int().positive();
export async function handlePlans(context: AuthenticatedContext): Promise<Response | undefined> {
    const { request, requestId, path, action, method, body, signal, respond, user } = context;
    if (action === "plans" && method === "GET")
        return respond((await listRecords<SavedPlan>("plan", user.id)).map(r => summarizePlan(r.data)));
    if (action === "plans" && method === "POST") {
        limit(`generation:${user.id}`, 3, 60000);
        const input = z.object({ requirements: requirementsSchema, confirmed: z.literal(true) }).strict().parse(body);
        input.requirements.taxiCount = taxiCountFor(input.requirements.travelers);
        const preview = await planTrip(input.requirements, signal);
        const now = new Date().toISOString();
        const plan: SavedPlan = { id: preview.id, version: 1, requirements: input.requirements, days: preview.days, warnings: preview.warnings, legs: {}, activityCostCny: preview.costSummary.knownActivityCostCny, messages: [], proposal: null, createdAt: now, updatedAt: now };
        await finalizePlan(plan, signal, undefined, true);
        return respond(await savePlan(plan, user.id, 0));
    }
    if (path[0] === "plans" && path[1]) {
        const id = z.string().uuid().parse(path[1]);
        const record = await ownedPlan(id, user.id);
        const plan = record.data;
        if (path.length === 2 && method === "GET")
            return respond(plan);
        if (path.length === 2 && method === "DELETE") {
            await deleteRecord(record.id, user.id);
            return respond(null);
        }
        if (path.length === 2 && method === "PATCH") {
            const input = z.object({ baseVersion: versionSchema, days: daysSchema, routePreferences: routePreferencesSchema.optional() }).strict().parse(body);
            if (plan.version !== input.baseVersion)
                throw new RequestError("VERSION_CONFLICT", "行程已更新，请重新打开。", 409);
            const next = structuredClone(plan);
            next.days = normalizeDays(input.days, plan);
            const pairs = new Set(next.days.flatMap(d => d.stops.slice(1).map((to, i) => `${d.stops[i].id}:${to.id}`)));
            if (input.routePreferences?.some(p => !pairs.has(`${p.from}:${p.to}`)))
                throw new RequestError("INVALID_ROUTE", "出行方式对应的景点已改变，请重新选择。", 400);
            const preferences = input.routePreferences ?? plan.routePreferences;
            if (preferences)
                next.routePreferences = preferences.filter(p => pairs.has(`${p.from}:${p.to}`));
            next.version++;
            next.proposal = null;
            await finalizePlan(next, signal, plan);
            return respond(await savePlan(next, user.id, record.revision));
        }
        if (path[2] === "places" && method === "POST") {
            limit(`places:${user.id}`, 10);
            if (path[3] === "search") {
                const input = z.object({ stopId: z.string().uuid(), query: z.string().trim().min(1).max(120) }).strict().parse(body);
                if (!plan.days.some(d => d.stops.some(s => s.id === input.stopId)))
                    throw new RequestError("NOT_FOUND", "景点不存在。", 404);
                return respond(await searchPlaceCandidates(input.query, plan.requirements.destination, signal));
            }
            if (path[3] === "select") {
                const input = z.object({ stopId: z.string().uuid(), amapId: z.string().regex(/^[a-zA-Z0-9]{1,40}$/), baseVersion: versionSchema }).strict().parse(body);
                if (input.baseVersion !== plan.version)
                    throw new RequestError("VERSION_CONFLICT", "行程已更新，请重新打开。", 409);
                const selected = await confirmStopPlace(plan, input.stopId, input.amapId, signal);
                await finalizePlan(selected, signal, structuredClone(selected));
                return respond(await savePlan(selected, user.id, record.revision));
            }
        }
        if (path[2] === "transport" && method === "POST") {
            const input = z.object({ baseVersion: versionSchema, transportMode: transportModeSchema, taxiCount: z.number().int().min(1).max(50).optional() }).strict().parse(body);
            if (input.baseVersion !== plan.version)
                throw new RequestError("VERSION_CONFLICT", "行程已更新，请重新打开。", 409);
            limit(`refresh:${user.id}`, 3);
            const next = structuredClone(plan);
            next.requirements.transportMode = input.transportMode;
            next.routePreferences = [];
            next.requirements.taxiCount = taxiCountFor(next.requirements.travelers);
            next.version++;
            next.proposal = null;
            await finalizePlan(next, signal, plan);
            return respond(await savePlan(next, user.id, record.revision));
        }
        if (path[2] === "refresh" && method === "POST") {
            const input = z.object({ baseVersion: versionSchema }).strict().parse(body);
            if (input.baseVersion !== plan.version)
                throw new RequestError("VERSION_CONFLICT", "行程已更新，请重新打开。", 409);
            limit(`refresh:${user.id}`, 3);
            const next = structuredClone(plan);
            next.version++;
            next.proposal = null;
            await finalizePlan(next, signal);
            return respond(await savePlan(next, user.id, record.revision));
        }
        if (path.length === 3 && path[2] === "chat" && method === "DELETE") {
            const input = z.object({ baseVersion: versionSchema, messageIndex: z.number().int().nonnegative().optional() }).strict().parse(body);
            if (plan.version !== input.baseVersion)
                throw new RequestError("VERSION_CONFLICT", "对话已更新，请刷新后重试。", 409);
            if (input.messageIndex !== undefined && input.messageIndex >= plan.messages.length)
                throw new RequestError("NOT_FOUND", "消息不存在，请刷新后重试。", 404);
            if (input.messageIndex !== undefined && plan.messages[input.messageIndex].role !== "user")
                throw new RequestError("INVALID_MESSAGE", "只能选择用户消息，AI 回答会一并删除。", 400);
            const next = structuredClone(plan);
            if (input.messageIndex === undefined) {
                next.messages = [];
            } else {
                const start = input.messageIndex;
                let end = start + 1;
                while (end < next.messages.length && next.messages[end].role === "assistant") end++;
                next.messages.splice(start, end - start);
            }
            next.proposal = null;
            next.version++;
            return respond(await savePlan(next, user.id, record.revision));
        }
        if (path[2] === "chat" && method === "POST") {
            limit(`ai:${user.id}`, 10);
            const input = z.object({ text: z.string().trim().min(1).max(4000), baseVersion: versionSchema }).strict().parse(body);
            if (plan.version !== input.baseVersion)
                throw new RequestError("VERSION_CONFLICT", "行程已更新，请重新打开。", 409);
            return chatStreamResponse(signal, requestId, async (emit, streamSignal) => {
                const next = await chatWithPlan(plan, input.text, streamSignal, emit);
                streamSignal.throwIfAborted();
                emit({ type: "progress", stage: "saving", message: "正在保存对话和待确认方案…" });
                const saved = await savePlan(next, user.id, record.revision);
                emit({ type: "done", plan: saved });
            });
        }
        if (path[2] === "proposal" && method === "POST") {
            const input = z.object({ id: z.string().uuid(), accept: z.boolean() }).strict().parse(body);
            if (!plan.proposal || plan.proposal.id !== input.id)
                throw new RequestError("NOT_FOUND", "修改方案不存在。", 404);
            const proposal = plan.proposal;
            if (input.accept) {
                if (proposal.baseVersion !== plan.version || new Date(proposal.expiresAt).getTime() < Date.now())
                    throw new RequestError("VERSION_CONFLICT", "方案已过期或行程版本改变，请重新提出修改。", 409);
                const next = structuredClone(plan);
                next.days = proposal.days;
                next.version++;
                next.proposal = null;
                await finalizePlan(next, signal, plan);
                return respond(await savePlan(next, user.id, record.revision));
            }
            plan.proposal = null;
            return respond(await savePlan(plan, user.id, record.revision));
        }
        if (path[2] === "map" && method === "GET") {
            if (!process.env.AMAP_API_KEY)
                throw new RequestError("NOT_CONFIGURED", "高德地图未配置。", 503);
            const dayNumber = z.coerce.number().int().min(1).max(plan.days.length).parse(new URL(request.url).searchParams.get("day"));
            const layout = buildRouteMap(plan.days[dayNumber - 1], plan.legs[dayNumber] || []);
            if (!layout)
                throw new RequestError("MAP_UNAVAILABLE", "当前天没有可核验位置。", 404);
            const query = new URLSearchParams({ key: process.env.AMAP_API_KEY, size: `${layout.width}*${layout.height}`, location: `${layout.center.longitude},${layout.center.latitude}`, zoom: String(layout.zoom) });
            const response = await fetch(`https://restapi.amap.com/v3/staticmap?${query}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), cache: "no-store", redirect: "error" });
            const type = response.headers.get("content-type") || "";
            const imageFormat = /^image\/(png|jpeg|gif)(?:;|$)/.exec(type);
            if (!response.ok || !imageFormat)
                throw new RequestError("MAP_UNAVAILABLE", "地图服务暂不可用。", 502);
            const bytes = await response.arrayBuffer();
            if (bytes.byteLength > 4000000)
                throw new RequestError("MAP_UNAVAILABLE", "地图响应过大。", 502);
            const imageType = `image/${imageFormat[1]}` as "image/png" | "image/jpeg" | "image/gif";
            return new Response(renderRouteMap(layout, new Uint8Array(bytes), imageType), { headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; img-src data:; sandbox" } });
        }
    }
}
