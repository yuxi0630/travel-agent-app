import {z} from "zod";
import type {Leg,RouteStep} from "@/shared/app";
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const array=(value:unknown):unknown[]=>Array.isArray(value)?value:[];
const text=(value:unknown)=>typeof value==="string"?value:"";
// AMap emits placeholder objects such as railway:{via_stops:[],alters:[],spaces:[]}.
// Object keys alone do not establish an actual railway or coach service.
function hasPayload(value:unknown):boolean {
  if(typeof value==="string")return value.trim().length>0;
  if(typeof value==="number")return Number.isFinite(value);
  if(Array.isArray(value))return value.some(hasPayload);
  if(value&&typeof value==="object")return Object.values(value).some(hasPayload);
  return false;
}
function numeric(value:unknown){if((typeof value!=="string"&&typeof value!=="number")||String(value).trim()==="")return null;const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;}
const minutes=(value:unknown)=>{const n=numeric(value);return n===null?null:Math.ceil(n/60);};
export function parseTransit(raw:unknown,base:Leg):Leg{
  const parsed=z.object({route:z.object({transits:z.array(z.unknown())})}).safeParse(raw);
  if(!parsed.success)throw new Error("Invalid transit response");
  // The API's strategy=0 ranks the fastest available schemes. Use one complete scheme.
  for(const item of parsed.data.route.transits){
    const scheme=object(item),duration=minutes(scheme.duration),segments=array(scheme.segments);
    if(duration===null||!segments.length)continue;
    const steps:RouteStep[]=[],geometry:string[]=[];let meters=0,complete=true;
    for(const segmentValue of segments){
      const segment=object(segmentValue),walking=object(segment.walking);
      if(Object.keys(walking).length){
        const distance=numeric(walking.distance);if(distance===null){complete=false;break;}meters+=distance;
        const instructions=array(walking.steps).map(s=>text(object(s).instruction)).filter(Boolean);
        if(distance>0)steps.push({mode:"walking",instruction:instructions.join("；")||`步行约 ${distance} 米`,minutes:minutes(walking.duration)});
        for(const s of array(walking.steps)){const line=text(object(s).polyline);if(line)geometry.push(line);}
      }
      const bus=object(segment.bus),line=object(array(bus.buslines)[0]);
      if(Object.keys(line).length){
        const name=text(line.name),from=text(object(line.departure_stop).name),to=text(object(line.arrival_stop).name),distance=numeric(line.distance);
        if(!name||!from||!to||distance===null){complete=false;break;}meters+=distance;
        const via=numeric(line.via_num);
        steps.push({mode:"transit",instruction:`乘坐 ${name}：${from} 上车 → ${to} 下车${via===null?"":`（约 ${via+1} 站）`}`,minutes:minutes(line.duration)});
        const polyline=text(line.polyline);if(polyline)geometry.push(polyline);
      }
      // Do not present an incomplete railway/coach scheme as a complete local transit route.
      if(hasPayload(segment.railway)||hasPayload(segment.coach)){complete=false;break;}
    }
    if(complete&&steps.length)return {...base,mode:"transit",minutes:duration,meters,steps,polyline:geometry.join(";"),farePerPersonCny:numeric(scheme.cost),fetchedAt:new Date().toISOString(),status:"verified"};
  }
  return base;
}
