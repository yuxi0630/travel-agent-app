import "server-only";
import {z} from "zod";
import type {SavedPlan} from "@/shared/app";
import {mealBreakSchema} from "@/shared/planning";
import {timeMinutes} from "@/shared/meal-time";
import {planningModel} from "@/server/providers/planning-model";

const time=z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const responseSchema=z.object({explanation:z.string().min(1).max(2000),days:z.array(z.object({dayNumber:z.number().int().positive(),stops:z.array(z.object({stopId:z.string().uuid(),startTime:time,durationMinutes:z.number().int().min(15).max(720)}).strict()).max(12),mealBreaks:z.array(mealBreakSchema).max(3)}).strict()).min(1).max(30)}).strict();
const instruction=`你是旅行行程重排器。先前单纯顺延未解决冲突，需要根据真实路线耗时重新分配时间。只输出 JSON，禁止工具调用。
完整遵守原始需求、特殊要求与 timeLocked 固定预约/航班/车次。不要将固定活动推迟来掩盖迟到。围绕固定到场时刻倒排，尽量保留景点顺序和游览时长，必要时提前弹性活动、调整弹性用餐时间，再适度缩短游览；只可移除 requiredVisit 明确为 false 的可选景点。durationLocked 为 true 的游览时长不可改变。未给最短时长的旧景点最多缩短25%，且不得少于原时长与30分钟的较小值；有 minDurationMinutes 时不可低于它。不得提前当天原定最早开始时间，不得跨午夜。
用餐仅预留时间，不推荐地点。保持原有每个用餐块及其时长，可在原开始时间前90分钟至后120分钟内调整。明确 timeLocked 的用餐块不可移动。原文明确规定的作息/预约/游览时长也必须遵守。
只能使用给定景点 ID，不得增添/替换景点或虚构交通耗时。重排后路线由后端重查，原路线仅供参考。返回完整天数，景点可跨天调整，但固定景点不能跨天。同一景点 ID 只出现一次，保留必去景点。
格式：{"explanation":"重排原因与取舍","days":[{"dayNumber":1,"stops":[{"stopId":"已有ID","startTime":"09:00","durationMinutes":120}],"mealBreaks":[{"label":"午餐","startTime":"12:00","durationMinutes":60}]}]}。`;

export async function rescheduleWithModel(plan:SavedPlan,signal:AbortSignal,model=planningModel):Promise<{candidate:SavedPlan;explanation:string}|null>{
  const originalStops=new Map(plan.days.flatMap(day=>day.stops.map(stop=>[stop.id,{stop,dayNumber:day.dayNumber}] as const)));
  const days=plan.days.map(day=>({dayNumber:day.dayNumber,date:day.date,mealBreaks:day.mealBreaks,stops:day.stops.map(({id,name,description,startTime,durationMinutes,timeLocked,durationLocked,requiredVisit,minDurationMinutes})=>({id,name,description,startTime,durationMinutes,timeLocked,durationLocked,requiredVisit,minDurationMinutes}))}));
  const routes=Object.values(plan.legs).flat().map(({from,to,minutes,mode,status,departureDate,departureTime})=>({from,to,minutes,mode,status,departureDate,departureTime}));
  const result=await model([{role:"system",content:instruction},{role:"user",content:JSON.stringify({requirements:plan.requirements,days,routes,conflicts:plan.warnings})}],false,signal);
  if(result.tool_calls?.length)return null;
  const parsed=responseSchema.safeParse((()=>{try{return JSON.parse(result.content||"");}catch{return null;}})());
  if(!parsed.success||parsed.data.days.length!==plan.days.length)return null;
  const seen=new Set<string>();
  const candidate=structuredClone(plan);
  for(let index=0;index<parsed.data.days.length;index++){
    const next=parsed.data.days[index],oldDay=plan.days[index];
    if(next.dayNumber!==oldDay.dayNumber)return null;
    const floor=Math.min(...oldDay.stops.map(s=>timeMinutes(s.startTime)),...(oldDay.mealBreaks||[]).map(m=>timeMinutes(m.startTime)),1440);
    const stops=[];
    for(const visit of next.stops){
      const original=originalStops.get(visit.stopId);if(!original||seen.has(visit.stopId))return null;seen.add(visit.stopId);
      const old=original.stop;
      const minimum=old.minDurationMinutes??Math.max(Math.min(old.durationMinutes,30),Math.ceil(old.durationMinutes*.75));
      if(visit.durationMinutes<minimum||visit.durationMinutes>old.durationMinutes)return null;
      if(old.durationLocked&&visit.durationMinutes!==old.durationMinutes)return null;
      if(old.timeLocked&&(visit.startTime!==old.startTime||original.dayNumber!==next.dayNumber||visit.durationMinutes!==old.durationMinutes))return null;
      if(timeMinutes(visit.startTime)<floor||timeMinutes(visit.startTime)+visit.durationMinutes>1440)return null;
      stops.push({...old,startTime:visit.startTime,durationMinutes:visit.durationMinutes,minDurationMinutes:minimum});
    }
    if(next.stops.some((s,i)=>i>0&&timeMinutes(s.startTime)<timeMinutes(next.stops[i-1].startTime)+next.stops[i-1].durationMinutes))return null;
    const meals=oldDay.mealBreaks||[];
    if(next.mealBreaks.length!==meals.length||new Set(next.mealBreaks.map(m=>m.label)).size!==next.mealBreaks.length)return null;
    const nextMeals=[];
    for(const meal of next.mealBreaks){
      const old=meals.find(m=>m.label===meal.label);if(!old||old.durationMinutes!==meal.durationMinutes)return null;
      const shift=timeMinutes(meal.startTime)-timeMinutes(old.startTime);
      if(shift< -90||shift>120||(old.timeLocked&&shift!==0)||timeMinutes(meal.startTime)+meal.durationMinutes>1440)return null;
      nextMeals.push({...old,startTime:meal.startTime});
    }
    candidate.days[index]={...oldDay,stops,mealBreaks:nextMeals};
  }
  for(const [id,{stop}] of originalStops)if(!seen.has(id)&&(stop.requiredVisit!==false||stop.timeLocked))return null;
  return {candidate,explanation:parsed.data.explanation};
}
