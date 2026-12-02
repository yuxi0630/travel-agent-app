import "server-only";
import type {SavedPlan,AppDay} from "@/shared/app";
import {resolvePlaceId} from "@/server/providers/amap";
import {RequestError} from "@/server/http/request";
import {enrichPlan} from "./enrich-plan";
export async function confirmStopPlace(plan:SavedPlan,stopId:string,amapId:string,signal:AbortSignal):Promise<SavedPlan>{
  if(!plan.days.some(d=>d.stops.some(s=>s.id===stopId)))throw new RequestError("NOT_FOUND","景点不存在。",404);
  const selected=await resolvePlaceId(amapId,plan.requirements.destination,signal);
  const next=structuredClone(plan),stop=next.days.flatMap(d=>d.stops).find(s=>s.id===stopId)!;
  stop.location={...selected.location,confirmed:true};stop.image=selected.image;
  // Other stops and routes can be reused, but adjacent routes must use the newly selected coordinates.
  const previous=structuredClone(plan);
  previous.days.flatMap(d=>d.stops).find(s=>s.id===stopId)!.location=stop.location;
  previous.days.flatMap(d=>d.stops).find(s=>s.id===stopId)!.image=stop.image;
  for(const day of Object.keys(previous.legs))previous.legs[day]=previous.legs[day].filter(l=>l.from!==stopId&&l.to!==stopId);
  next.version++;next.proposal=null;
  return enrichPlan(next,signal,previous);
}
export function normalizeDays(days: AppDay[], plan: SavedPlan): AppDay[] {
  if (days.length !== plan.requirements.days) throw new RequestError("INVALID_DAYS", "不能改变已确认的旅行天数。", 400);
  const ids = days.flatMap(d => d.stops.map(s => s.id));
  if (new Set(ids).size !== ids.length) throw new RequestError("DUPLICATE_STOP", "景点 ID 不能重复。", 400);
  return days.map((d,i) => ({ ...d, restaurantRecommendations:plan.days[i].restaurantRecommendations, dayNumber: i+1, date: plan.days[i].date, stops: d.stops.map(s => ({ ...s, sources: plan.days.flatMap(day => day.stops).find(old => old.id === s.id && old.name === s.name)?.sources || [], cost: { amountCny: s.cost.amountCny, kind: s.cost.amountCny === null ? "unknown" : "estimated" }, location: null, image: null })) }));
}
