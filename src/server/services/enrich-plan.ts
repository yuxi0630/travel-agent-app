import "server-only";
import type { SavedPlan, Leg } from "@/shared/app";
import { findPoi, findRoute } from "@/server/providers/amap";
import { findImage } from "@/server/providers/images";
import { validateSchedule } from "@/server/validation/itinerary";
import { ProviderError } from "@/server/providers/errors";
import { resolveUnmatchedPlaces, type PlaceTask } from "./place-resolution";
import { afterMeals } from "@/shared/meal-time";
import { removeDuplicatePlaces } from "@/shared/duplicate-places";
import { taxiCountFor, summarizeCosts } from "@/shared/costs";
async function parallel<T>(items: T[], action: (item: T) => Promise<void>) {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => { while (next < items.length) {
        const item = items[next++];
        await action(item);
    } }));
}
export async function enrichPlan(plan: SavedPlan, signal: AbortSignal, previous?: SavedPlan, autoDeduplicate = false): Promise<SavedPlan> {
    plan.requirements.taxiCount = taxiCountFor(plan.requirements.travelers);
    const oldStops = previous?.days.flatMap(d => d.stops) || [];
    const warnings: SavedPlan["warnings"] = [];
    const mode = plan.requirements.transportMode ?? "driving";
    if (mode === "transit")
        warnings.push({ code: "TRANSIT_SCHEDULE", message: plan.requirements.startDate ? "公共交通路线包含步行和换乘；班次、运营时间与参考票价以实际为准。" : "出发日期尚未确定，公共交通路线为未指定日期的参考方案，确定日期后应重新查询班次。" });
    let stops = plan.days.flatMap(d => d.stops);
    const memo = new Map<string, ReturnType<typeof findPoi>>();
    const unresolved: PlaceTask[] = [];
    const placeIssues = new Map<string, {
        code: string;
        message: string;
    }>();
    await parallel(stops, async (stop) => {
        signal.throwIfAborted();
        const old = oldStops.find(s => s.id === stop.id && s.name === stop.name);
        if (old && (old.location || old.locationIssue)) {
            stop.location = old.location;
            stop.image = old.image;
            stop.locationIssue = old.locationIssue;
            if (!old.location && old.locationIssue)
                placeIssues.set(stop.id, old.locationIssue);
            return;
        }
        // Only server-resolved selections can reach this branch; editable inputs discard coordinates.
        if (stop.location?.confirmed)
            return;
        stop.location = null;
        stop.image = null;
        delete stop.locationIssue;
        try {
            let found = memo.get(stop.name);
            if (!found) {
                found = findPoi(stop.name, plan.requirements.destination, signal);
                memo.set(stop.name, found);
            }
            const value = await found;
            stop.location = value.location;
            stop.image = value.image;
            if (value.issue) {
                placeIssues.set(stop.id, value.issue);
                if (["POI_NOT_FOUND", "POI_AMBIGUOUS"].includes(value.issue.code))
                    unresolved.push({ stop, candidates: value.candidates || [] });
            }
        }
        catch (error) {
            placeIssues.set(stop.id, { code: error instanceof ProviderError ? error.code : "POI_FAILED", message: `位置查询失败：${error instanceof ProviderError ? error.message : "返回内容异常，请稍后重试。"}` });
        }
        if (!stop.image)
            try {
                stop.image = await findImage(stop.name, plan.requirements.destination, signal);
            }
            catch { /* image is optional */ }
    });
    if (unresolved.length && process.env.DEEPSEEK_API_KEY) {
        const resolution = await resolveUnmatchedPlaces(plan.requirements, unresolved, signal);
        for (const task of unresolved) {
            const matched = resolution.matches.get(task.stop.id);
            if (matched) {
                task.stop.location = { ...matched.location, matchedName: matched.name };
                task.stop.image = matched.image || task.stop.image;
                placeIssues.delete(task.stop.id);
            }
            else if (resolution.issues.has(task.stop.id))
                placeIssues.set(task.stop.id, { code: "POI_AUTO_RESOLUTION_FAILED", message: resolution.issues.get(task.stop.id)! });
        }
    }
    if (autoDeduplicate) {
        const removed = removeDuplicatePlaces(plan.days);
        stops = plan.days.flatMap(d => d.stops);
        if (removed.length)
            warnings.push({ code: "DUPLICATES_REMOVED", message: "高德定位后识别出的重复景点已移除，空出的时段留作自由活动。" });
    }
    for (const stop of stops) {
        const issue = placeIssues.get(stop.id);
        if (issue && !stop.location) {
            stop.locationIssue = issue;
            warnings.push({ code: issue.code, message: `「${stop.name}」：${issue.message}` });
        }
        else
            delete stop.locationIssue;
    }
    plan.legs = {};
    const oldLegs = Object.values(previous?.legs || {}).flat();
    for (const day of plan.days) {
        const legs: Leg[] = [];
        plan.legs[day.dayNumber] = legs;
        const pairs = day.stops.slice(1).map((to, i) => ({ from: day.stops[i], to, index: i }));
        await parallel(pairs, async ({ from, to, index }) => {
            const mode = plan.routePreferences?.find(p => p.from === from.id && p.to === to.id)?.mode ?? plan.requirements.transportMode ?? "driving";
            const end = afterMeals(Number(from.startTime.slice(0, 2)) * 60 + Number(from.startTime.slice(3)) + from.durationMinutes, 0, day.mealBreaks);
            const departureTime = `${String(Math.floor(end / 60) % 24).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
            let departureDate = day.date;
            if (departureDate && end >= 1440) {
                const date = new Date(`${departureDate}T00:00:00Z`);
                date.setUTCDate(date.getUTCDate() + Math.floor(end / 1440));
                departureDate = date.toISOString().slice(0, 10);
            }
            const unchanged = (current: typeof from) => { const old = oldStops.find(s => s.id === current.id); return old?.name === current.name && old.location?.amapId === current.location?.amapId && old.location?.longitude === current.location?.longitude && old.location?.latitude === current.location?.latitude; };
            const old = oldLegs.find(l => l.from === from.id && l.to === to.id && (l.requestedMode ?? l.mode) === mode && unchanged(from) && unchanged(to) && (mode !== "transit" || (l.departureTime === departureTime && l.departureDate === departureDate)));
            // Older driving legs predate taxi estimates. Fetch them once to obtain a fare (or explicit null).
            if (old && (mode !== "driving" || old.taxiFareCny !== undefined)) {
                legs[index] = old;
                return;
            }
            try {
                legs[index] = await findRoute(from, to, signal, { mode, city: plan.requirements.destination, date: departureDate, time: departureTime });
                const route = legs[index];
                const adjusted = route.status === "verified" ? afterMeals(end, (route.minutes || 0) + 10, day.mealBreaks) : end;
                if (adjusted > end) {
                    let date = day.date;
                    if (date && adjusted >= 1440) {
                        const parsed = new Date(`${date}T00:00:00Z`);
                        parsed.setUTCDate(parsed.getUTCDate() + Math.floor(adjusted / 1440));
                        date = parsed.toISOString().slice(0, 10);
                    }
                    const time = `${String(Math.floor(adjusted / 60) % 24).padStart(2, "0")}:${String(adjusted % 60).padStart(2, "0")}`;
                    // One bounded requery: the actual departure is after the reserved meal, not before it.
                    legs[index] = await findRoute(from, to, signal, { mode, city: plan.requirements.destination, date, time });
                }
            }
            catch (error) {
                if (error instanceof ProviderError && !warnings.some(w => w.code === error.code))
                    warnings.push({ code: error.code, message: `路线查询失败：${error.message}` });
                legs[index] = { from: from.id, to: to.id, mode, minutes: null, meters: null, polyline: "", fetchedAt: null, status: "unavailable" };
            }
        });
        legs.forEach((leg, index) => {
            if (leg.status !== "verified")
                warnings.push({ code: "ROUTE_UNKNOWN", message: `第 ${day.dayNumber} 天「${day.stops[index].name} → ${day.stops[index + 1].name}」交通耗时未知${leg.unavailableReason ? `：${leg.unavailableReason}` : ""}。` });
            else {
                const before = day.stops[index], after = day.stops[index + 1];
                const minute = (v: string) => +v.slice(0, 2) * 60 + +v.slice(3);
                const transfer = (leg.minutes || 0) + 10;
                if (minute(after.startTime) < afterMeals(minute(before.startTime) + before.durationMinutes, transfer, day.mealBreaks) + transfer)
                    warnings.push({ code: "ROUTE_TIME_CONFLICT", message: `第 ${day.dayNumber} 天前往「${after.name}」的时间不足，需计入${(leg.requestedMode ?? leg.mode) === "transit" ? "公共交通（含步行）" : "驾车"} ${leg.minutes} 分钟与 10 分钟缓冲，并避开用餐预留。` });
                if ((leg.meters || 0) > 100000)
                    warnings.push({ code: "LONG_ROUTE", message: `第 ${day.dayNumber} 天单段超过 100 公里，请检查目的地和路线。` });
            }
        });
    }
    const validation = validateSchedule({ days: plan.days.map(d => ({ dayNumber: d.dayNumber, mealBreaks: d.mealBreaks, stops: d.stops.map(s => ({ ...s, estimatedCostCny: s.cost.kind === "unknown" ? null : s.cost.amountCny, sourceIds: s.sources.map(e => e.id) })) })) }, plan.requirements);
    plan.activityCostCny = validation.costCny;
    const costs = summarizeCosts(plan);
    const budget = plan.requirements.budgetCny;
    if (budget !== null && costs.totalCny !== null && Math.round(costs.totalCny * 100) > Math.round(budget * 100))
        warnings.push({ code: "OVER_BUDGET", message: "已取得的活动和交通费用小计已超出总预算，尚不含食宿等其他费用。" });
    plan.warnings = [...validation.warnings.filter(w => w.code !== "OVER_BUDGET"), ...warnings,
        ...(costs.totalCny === null ? [] : [{ code: "INCOMPLETE_COST", message: `小计包含已取得的活动与交通参考费用，不含食宿等其他项目${costs.hasDriving ? "；驾车按参考打车费计，实际收费以乘车平台或计价器为准" : ""}。` }]),
        { code: "OPENING_HOURS", message: "开放时间、预约与票价仍需以官方为准。" },
    ];
    if (stops.some(s => !s.location))
        plan.warnings.push({ code: "LOCATION_UNKNOWN", message: "部分景点未唯一匹配高德 POI，未生成其位置或路线。" });
    return plan;
}
