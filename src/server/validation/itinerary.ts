import { draftSchema, type Draft, type Evidence, type PlanningPreview } from "@/shared/planning";
import type { Requirements } from "@/shared/contracts";
import {timeMinutes} from "@/shared/meal-time";
import {duplicatePlaces} from "@/shared/duplicate-places";

export function parseGroundedDraft(value: unknown, requirements: Requirements, evidence: Evidence[]): Draft {
  const draft = draftSchema.parse(value);
  if (draft.days.length !== requirements.days) throw new Error("旅行天数与确认需求不一致");
  const sourceIds = new Set(evidence.map(e => e.id));
  draft.days.forEach((day, index) => {
    if (day.dayNumber !== index + 1) throw new Error("天数必须按顺序连续排列");
    for (const stop of day.stops) {
      if (stop.sourceIds.some(id => !sourceIds.has(id))) throw new Error("包含不存在的搜索来源");
    }
  });
  return draft;
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export function validateSchedule(draft: Draft, requirements: Requirements) {
  const warnings: PlanningPreview["warnings"] = [];
  for(const duplicate of duplicatePlaces(draft.days))warnings.push({code:"DUPLICATE_PLACE",message:`第 ${duplicate.dayNumber} 天「${duplicate.name}」重复安排，已在第 ${duplicate.firstDay} 天出现；请保留首次并替换后续安排。`});
  let costCents = 0;
  for (const day of draft.days) {
    const meals=[...(day.mealBreaks||[])].sort((a,b)=>timeMinutes(a.startTime)-timeMinutes(b.startTime));
    meals.forEach((meal,index)=>{
      const start=timeMinutes(meal.startTime),end=start+meal.durationMinutes;
      if(end>1440)warnings.push({code:"MEAL_CROSSES_MIDNIGHT",message:`第 ${day.dayNumber} 天${meal.label}预留时间跨越午夜。`});
      if(index&&start<timeMinutes(meals[index-1].startTime)+meals[index-1].durationMinutes)warnings.push({code:"MEAL_OVERLAP",message:`第 ${day.dayNumber} 天用餐预留时间互相重叠。`});
      for(const stop of day.stops)if(timeMinutes(stop.startTime)<end&&timeMinutes(stop.startTime)+stop.durationMinutes>start)warnings.push({code:"MEAL_TIME_CONFLICT",message:`第 ${day.dayNumber} 天「${stop.name}」占用了${meal.label}预留时间。`});
    });
    let previousEnd = 0; let duration = 0;
    day.stops.forEach((stop, index) => {
      const start = minutes(stop.startTime); const end = start + stop.durationMinutes;
      if (index && start < previousEnd) warnings.push({ code: "TIME_CONFLICT", message: `第 ${day.dayNumber} 天「${stop.name}」与上一活动时间冲突。` });
      else if (index && start - previousEnd < 30) warnings.push({ code: "TRANSFER_BUFFER", message: `第 ${day.dayNumber} 天「${stop.name}」前预留不足 30 分钟，实际交通待核验。` });
      if (end > 1440) warnings.push({ code: "CROSSES_MIDNIGHT", message: `第 ${day.dayNumber} 天「${stop.name}」超出当天。` });
      previousEnd = Math.max(previousEnd, end); duration += stop.durationMinutes;
      if (stop.estimatedCostCny !== null) costCents += Math.round(stop.estimatedCostCny * 100);
    });
    if (duration > 600) warnings.push({ code: "DAILY_OVERLOAD", message: `第 ${day.dayNumber} 天游览超过 10 小时，建议减少活动。` });
  }
  if (requirements.budgetCny !== null && costCents > Math.round(requirements.budgetCny * 100)) warnings.push({ code: "OVER_BUDGET", message: "仅活动估算费用已超出总预算，尚未包含住宿、餐饮和交通。" });
  return { warnings, costCny: costCents / 100 };
}

export function buildPreview(draft: Draft, requirements: Requirements, evidence: Evidence[], searchUsage: PlanningPreview["searchUsage"]): PlanningPreview {
  const validation = validateSchedule(draft, requirements);
  return {
    id: crypto.randomUUID(), requirements, generatedAt: new Date().toISOString(), searchUsage,
    days: draft.days.map(day => {
      let date: string | null = null;
      if (requirements.startDate) {
        const calendar = new Date(`${requirements.startDate}T00:00:00Z`);
        calendar.setUTCDate(calendar.getUTCDate() + day.dayNumber - 1);
        date = calendar.toISOString().slice(0, 10);
      }
      return { dayNumber: day.dayNumber, date,...(day.mealBreaks?{mealBreaks:day.mealBreaks}:{}), stops: day.stops.map(stop => ({
        id: crypto.randomUUID(), name: stop.name, description: stop.description, startTime: stop.startTime,
        durationMinutes: stop.durationMinutes,
        ...(stop.timeLocked?{timeLocked:true}:{}),
        ...(stop.durationLocked?{durationLocked:true}:{}),...(stop.requiredVisit!==undefined?{requiredVisit:stop.requiredVisit}:{}),...(stop.minDurationMinutes?{minDurationMinutes:stop.minDurationMinutes}:{}),
        cost: { amountCny: stop.estimatedCostCny, kind: stop.estimatedCostCny === null ? "unknown" : "estimated" },
        sources: [...new Set(stop.sourceIds)].map(id => evidence.find(e => e.id === id)!),
      })) };
    }),
    warnings: [...validation.warnings,
      { code: "ROUTES_PENDING", message: "高德路线尚未接入，交通耗时、可达性和路线合理性未核验。30 分钟仅为规划缓冲，不是真实耗时。" },
      { code: "OPENING_HOURS_UNVERIFIED", message: "搜索摘要不代表官方确认；开放时间、预约条件和票价请以景点官方信息为准。" },
      { code: "INCOMPLETE_COST", message: "费用为所有出行人的活动估算小计，不含住宿、餐饮、城际及市内交通；无法判断完整预算是否充足。" },
    ],
    costSummary: { knownActivityCostCny: validation.costCny, hasUnknownCosts: true, scope: "all_travelers_activities_only" },
  };
}
