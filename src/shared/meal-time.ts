type Meal={startTime:string;durationMinutes:number};
export const timeMinutes=(time:string)=>Number(time.slice(0,2))*60+Number(time.slice(3));
/** Earliest contiguous interval that does not consume reserved meal time. */
export function afterMeals(start:number,duration:number,meals:Meal[]=[]):number{
  let result=start;
  for(const meal of [...meals].sort((a,b)=>timeMinutes(a.startTime)-timeMinutes(b.startTime))){
    const begin=timeMinutes(meal.startTime),end=begin+meal.durationMinutes;
    if(result<end&&(duration===0?result>=begin:result+duration>begin))result=end;
  }
  return result;
}
