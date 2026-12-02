import type {SavedPlan} from "./app";
export type PlanSummary={id:string;destination:string;days:number;updatedAt:string;version:number;startDate:string|null;endDate:string|null;status:"undated"|"upcoming"|"ongoing"|"completed";cover:NonNullable<SavedPlan["days"][number]["stops"][number]["image"]>|null};
export function summarizePlan(plan:SavedPlan,today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())):PlanSummary {
  const start=plan.requirements.startDate||plan.days[0]?.date||null;
  const parsed=start&&/^\d{4}-\d{2}-\d{2}$/.test(start)?new Date(`${start}T00:00:00Z`):null;
  const startDate=parsed&&Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===start?start:null;
  let endDate:string|null=null;
  if(startDate){const end=new Date(`${startDate}T00:00:00Z`);end.setUTCDate(end.getUTCDate()+plan.requirements.days-1);endDate=end.toISOString().slice(0,10);}
  const status=!startDate||!endDate?"undated":today<startDate?"upcoming":today>endDate?"completed":"ongoing";
  const cover=plan.days.flatMap(day=>day.stops).find(stop=>stop.image?.url)?.image||null;
  return {id:plan.id,destination:plan.requirements.destination,days:plan.requirements.days,updatedAt:plan.updatedAt,version:plan.version,startDate,endDate,status,cover};
}
