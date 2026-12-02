type Visit={name:string;location?:{amapId:string}|null};
type Day<T extends Visit>={dayNumber:number;stops:T[]};
const normalize=(value:string)=>value.normalize("NFKC").toLowerCase().replace(/[\s·•・，,。._—-]/g,"");
export function duplicatePlaces<T extends Visit>(days:Day<T>[]){
  const names=new Map<string,number>(),pois=new Map<string,number>();
  const duplicates:{dayNumber:number;index:number;name:string;firstDay:number}[]=[];
  for(const day of days)day.stops.forEach((stop,index)=>{
    const name=normalize(stop.name),poi=stop.location?.amapId;
    const firstDay=(poi?pois.get(poi):undefined)??names.get(name);
    if(firstDay!==undefined)duplicates.push({dayNumber:day.dayNumber,index,name:stop.name,firstDay});
    else {names.set(name,day.dayNumber);if(poi)pois.set(poi,day.dayNumber);}
  });
  return duplicates;
}
export function removeDuplicatePlaces<T extends Visit>(days:Day<T>[]){
  const duplicates=duplicatePlaces(days);
  const removed=new Set(duplicates.map(d=>`${d.dayNumber}:${d.index}`));
  for(const day of days)day.stops=day.stops.filter((_,index)=>!removed.has(`${day.dayNumber}:${index}`));
  return duplicates;
}
