import {preparePlanRestaurants} from "./prepare-plan-restaurants";
import "server-only";
import type {SavedPlan} from "@/shared/app";
import {enrichPlan} from "./enrich-plan";
import {afterMeals} from "@/shared/meal-time";
import {rescheduleWithModel} from "./reschedule";
import {planningModel} from "@/server/providers/planning-model";
/** A bounded deterministic pass after real route queries; never rewrites special requirements. */
function repairTravelTimes(plan: SavedPlan): boolean {
  let changed = false;
  const minute = (time:string) => +time.slice(0,2)*60 + +time.slice(3);
  for (const day of plan.days) {
    for (let index=0; index<day.stops.length; index++) {
      const before=day.stops[index-1], current=day.stops[index];
      const leg=plan.legs[day.dayNumber]?.[index-1];
      const transfer=leg?.status==="verified" ? (leg.minutes||0)+10 : 30;
      const arrival=before?afterMeals(minute(before.startTime)+before.durationMinutes,transfer,day.mealBreaks)+transfer:0;
      const required=afterMeals(Math.max(minute(current.startTime),arrival),current.durationMinutes,day.mealBreaks);
      if (!current.timeLocked && minute(current.startTime)<required && required+current.durationMinutes<=1440) {
        current.startTime=`${String(Math.floor(required/60)).padStart(2,"0")}:${String(required%60).padStart(2,"0")}`;
        changed=true;
      }
    }
  }
  return changed;
}

const conflictCodes=["ROUTE_TIME_CONFLICT","TIME_CONFLICT","MEAL_TIME_CONFLICT","MEAL_OVERLAP","CROSSES_MIDNIGHT","MEAL_CROSSES_MIDNIGHT"];
const conflicts=(plan:SavedPlan)=>plan.warnings.filter(w=>conflictCodes.includes(w.code)).length;
const unknownRoutes=(plan:SavedPlan)=>Object.values(plan.legs).flat().filter(leg=>leg.status!=="verified").length;

/** Fixed reconciliation + one optional no-tools LLM replan, followed by real API validation. */
export async function finalizePlan(plan:SavedPlan,signal:AbortSignal,previous?:SavedPlan,autoDeduplicate=false,dependencies:{enrich:typeof enrichPlan;model?:typeof planningModel;restaurants?:typeof preparePlanRestaurants}={enrich:enrichPlan}) {
  await dependencies.enrich(plan,signal,previous,autoDeduplicate);
  let changed=false,passes=0;
  const notes=plan.warnings.filter(w=>["DUPLICATES_REMOVED"].includes(w.code));
  for(let pass=0;pass<4;pass++){
    signal.throwIfAborted();
    const before=structuredClone(plan);
    if(!repairTravelTimes(plan))break;
    changed=true;passes++;
    // Uses previous coordinates and unchanged route legs. Transit departures that changed are re-queried.
    await dependencies.enrich(plan,signal,before);
  }
  if(conflicts(plan)>0&&(dependencies.model||process.env.DEEPSEEK_API_KEY)){
    try{
      const result=await rescheduleWithModel(plan,signal,dependencies.model??planningModel);
      if(result){
        await dependencies.enrich(result.candidate,signal,plan);
        // Moving a bus departure may change its duration: allow two final arithmetic adjustments.
        for(let pass=0;pass<2&&conflicts(result.candidate)>0;pass++){
          const before=structuredClone(result.candidate);
          if(!repairTravelTimes(result.candidate))break;
          await dependencies.enrich(result.candidate,signal,before);
        }
        if(conflicts(result.candidate)===0&&unknownRoutes(result.candidate)<=unknownRoutes(plan)){
          Object.assign(plan,result.candidate);
          notes.push({code:"AI_SCHEDULE_REPLANNED",message:`已根据固定时点及真实交通重新分配行程：${result.explanation}`});
        }else notes.push({code:"AI_REPLAN_NOT_ACCEPTED",message:"AI重排后未通过更严格的真实路线校验，已保留原方案及冲突，未使用未核实路线掩盖问题。"});
      }else notes.push({code:"AI_REPLAN_INVALID",message:"AI重排未满足固定时点或必去景点等约束，未应用该方案。"});
    }catch{signal.throwIfAborted();notes.push({code:"AI_REPLAN_FAILED",message:"自动重排服务暂不可用，已保留原方案和真实冲突。"});}
  }
  const unresolved=conflicts(plan)>0;
  for(const note of notes)if(!plan.warnings.some(w=>w.code===note.code))plan.warnings.push(note);
  if(changed)plan.warnings.push({code:"TIME_ADJUSTED",message:`已结合已获取的交通耗时、缓冲及用餐预留自动顺延弹性安排，并重查受影响路线（${passes}轮）；未核实的路段仍保留提示。`});
  if(unresolved)plan.warnings.push({code:"SCHEDULE_UNRESOLVED",message:plan.days.some(d=>d.stops.some(s=>s.timeLocked))?"部分固定时间或当日剩余时间无法同时满足，系统未擅自移动固定安排；相关冲突已保留。":"自动修正达到上限或当日剩余时间不足，仍有冲突；尚不能认定行程可按时完成。"});
  await (dependencies.restaurants??preparePlanRestaurants)(plan,signal);
  return plan;
}
