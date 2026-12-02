import type {Leg,SavedPlan} from "./app";
export const isKnownAmount=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value)&&value>=0;
const cents=(amount:number)=>Math.round(amount*100);
export const taxiCountFor=(travelers:number)=>Math.max(1,Math.ceil(travelers/4));
export function transportCostCny(leg:Leg|undefined,travelers:number):number|null{
  if(!leg||leg.status!=="verified")return null;
  if(leg.mode==="walking")return 0;
  if(leg.mode==="transit")return isKnownAmount(leg.farePerPersonCny)?cents(leg.farePerPersonCny)*travelers/100:null;
  // Taxi fare is per vehicle. Do not substitute road tolls or multiply by headcount.
  return isKnownAmount(leg.taxiFareCny)?cents(leg.taxiFareCny)*taxiCountFor(travelers)/100:null;
}
export function summarizeCosts(plan:Pick<SavedPlan,"requirements"|"days"|"legs">){
  let activity=0,transport=0,pricedActivities=0,pricedLegs=0,unpricedActivities=0,unpricedLegs=0,hasDriving=false;
  for(const day of plan.days){
    for(const stop of day.stops){if(stop.cost.kind!=="unknown"&&isKnownAmount(stop.cost.amountCny)){activity+=cents(stop.cost.amountCny);pricedActivities++;}else unpricedActivities++;}
    for(let i=1;i<day.stops.length;i++){
      const leg=plan.legs[day.dayNumber]?.find(l=>l.from===day.stops[i-1].id&&l.to===day.stops[i].id);
      if(leg?.mode==="driving")hasDriving=true;
      const amount=transportCostCny(leg,plan.requirements.travelers);
      if(amount!==null){transport+=cents(amount);pricedLegs++;}else unpricedLegs++;
    }
  }
  return {activityCny:pricedActivities?activity/100:null,transportCny:pricedLegs?transport/100:null,totalCny:pricedActivities+pricedLegs?(activity+transport)/100:null,pricedActivities,pricedLegs,unpricedActivities,unpricedLegs,hasDriving};
}
