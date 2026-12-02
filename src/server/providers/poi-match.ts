import type { AppStop } from "@/shared/app";

export type PoiCandidate = { id:string; name:string; location:string; cityname?:string|string[]; photos?:{url:string}[] };
export function normalizePoiName(value:string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\s·•・\-—_,，.。]/g, "");
}
const cityName=(city:string)=>normalizePoiName(city).replace(/市$/, "");
function withoutCity(value:string,city:string) {
  const normalized=normalizePoiName(value), prefix=cityName(city);
  return prefix && normalized.startsWith(prefix) ? normalized.slice(prefix.length).replace(/^市/,"") : normalized;
}
function baseName(value:string,city:string) {
  return withoutCity(value,city).replace(/\([^)]*\)/g, "").replace(/(?:国家|省级|市级)(?=森林公园$)/g,"").replace(/(?:传统风貌区|民俗风貌区|风景名胜区|历史文化街区|文创公园|文创园区|旅游景区|风景区|景区)$/, "");
}
function distance(a:string,b:string) {
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++) { const next=[i]; for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next; }
  return row[b.length];
}
export function poiCoordinates(poi:PoiCandidate):AppStop["location"] {
  const parts=poi.location.split(",");
  if(parts.length!==2 || parts.some(part=>!part.trim()))return null;
  const [longitude,latitude]=parts.map(Number);
  if(!Number.isFinite(longitude)||!Number.isFinite(latitude)||longitude < -180||longitude>180||latitude < -90||latitude>90)return null;
  return {longitude,latitude,amapId:poi.id,coordinateSystem:"GCJ-02"};
}
function score(query:string,poi:PoiCandidate,city:string) {
  const left=withoutCity(query,city),right=withoutCity(poi.name,city);
  if(left===right)return 1;
  // An entrance, car park, ticket office or branch is a different routing destination.
  if(/(?:停车场|售票处|游客中心|[东西南北]门|出入口|入口|出口|地铁站)/.test(right) && !/(?:停车场|售票处|游客中心|[东西南北]门|出入口|入口|出口|地铁站)/.test(left))return 0;
  if(/\([^)]*(?:店|分馆|分院|校区|分部)[^)]*\)/.test(right) && !left.includes(right.match(/\([^)]*\)/)?.[0]||"\u0000"))return 0;
  const leftBase=baseName(query,city),rightBase=baseName(poi.name,city);
  // Parenthetical text supplied by the planner may be a promotional subtitle.
  // A qualifier on the candidate is not discarded unless the query contains it.
  if(leftBase.length>=3 && leftBase===rightBase && (!right.includes("(") || left.includes(right.match(/\([^)]*\)/)?.[0]||"\u0000")))return .96;
  // Only very close long names qualify; short/common substrings never establish identity.
  if(!left.includes("(")&&!right.includes("(")&&Math.min(left.length,right.length)>=7) {
    const similarity=1-distance(left,right)/Math.max(left.length,right.length);
    if(similarity>=.88)return similarity;
  }
  return 0;
}
export function selectPoi(query:string,city:string,candidates:PoiCandidate[]) {
  const unique=[...new Map(candidates.map(p=>[p.id,p])).values()];
  const ranked=unique.flatMap(poi=>{
    const actualCity=typeof poi.cityname==="string"?cityName(poi.cityname):"";
    if(actualCity && actualCity!==cityName(city))return [];
    const location=poiCoordinates(poi);if(!location)return [];
    return [{poi,location,score:score(query,poi,city)}];
  }).filter(item=>item.score>=.88).sort((a,b)=>b.score-a.score);
  if(!ranked.length)return {status:"not_found" as const};
  if(ranked.length>1 && ranked[0].score-ranked[1].score<.08)return {status:"ambiguous" as const};
  return {status:"matched" as const,...ranked[0]};
}
export function poiQueries(name:string) {
  const compact=name.normalize("NFKC").trim();
  const base=compact.replace(/\([^)]*\)/g, "").trim();
  return [...new Set([compact,base])].filter(Boolean).slice(0,2);
}
