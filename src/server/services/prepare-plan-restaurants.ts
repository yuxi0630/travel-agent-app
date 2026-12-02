import "server-only";
import type {SavedPlan} from "@/shared/app";
import {recommendRestaurants,createRestaurantSearchState} from "./restaurant-recommendations";
import {restaurantContextKey,reusableRestaurants,matchedRestaurantRecommendations,type SavedRestaurants} from "@/shared/restaurants";
/** Try to prepare two verified restaurants per day without blocking a valid itinerary. */
export async function preparePlanRestaurants(plan:SavedPlan,signal:AbortSignal,generate=recommendRestaurants){
 let next=0;const prepared=new Map<number,SavedRestaurants>();
 const cancellation=new AbortController(),workSignal=AbortSignal.any([signal,cancellation.signal]);
 try{
  await Promise.all(Array.from({length:Math.min(2,plan.days.length)},async()=>{
   while(next<plan.days.length){
    workSignal.throwIfAborted();const day=plan.days[next++],contextKey=restaurantContextKey(plan.requirements,day);
    if(!day.stops.length){prepared.set(day.dayNumber,{restaurants:[],notice:null,contextKey,formatVersion:6,generatedAt:new Date().toISOString()});continue;}
    const existing=reusableRestaurants(day.restaurantRecommendations,contextKey)?matchedRestaurantRecommendations(day.restaurantRecommendations).restaurants:[];
    const found=new Map(existing.map(r=>[r.amapId,r])),searchState=createRestaurantSearchState();
    for(let attempt=0;attempt<2&&found.size<2;attempt++){
     workSignal.throwIfAborted();
     const searchDay={...day,mealBreaks:day.mealBreaks?.length?day.mealBreaks:[{label:"午餐" as const,startTime:"12:00",durationMinutes:60},{label:"晚餐" as const,startTime:"18:00",durationMinutes:60}],restaurantRecommendations:{contextKey,generatedAt:new Date().toISOString(),restaurants:[...found.values()],notice:null}};
     const searchPlan={...plan,days:plan.days.map(d=>d.dayNumber===day.dayNumber?searchDay:d)};
     try{const result=matchedRestaurantRecommendations(await generate(searchPlan,day.dayNumber,workSignal,undefined,attempt*2,searchState));for(const restaurant of result.restaurants)found.set(restaurant.amapId,restaurant);}
     catch{workSignal.throwIfAborted();}
    }
    prepared.set(day.dayNumber,{restaurants:[...found.values()].slice(0,2),notice:null,contextKey,formatVersion:6,generatedAt:new Date().toISOString()});
   }
  }));
 }catch(error){cancellation.abort();throw error;}
 for(const day of plan.days)day.restaurantRecommendations=prepared.get(day.dayNumber)!;
 plan.warnings=plan.warnings.filter(w=>w.code!=="RESTAURANTS_UNAVAILABLE");
 return plan;
}
