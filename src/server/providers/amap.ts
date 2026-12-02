import "server-only";
import { z } from "zod";
import type { AppStop, Leg,PlaceCandidate } from "@/shared/app";
import { providerJson } from "./http";
import { ProviderError } from "./errors";
import { poiQueries,selectPoi,poiCoordinates,normalizePoiName,type PoiCandidate } from "./poi-match";
import { queueAmap,waitRateLimitRetry } from "./amap-queue";
import type {TransportMode} from "@/shared/contracts";
import {parseTransit} from "./transit";
/** Missing or malformed vendor money is unknown, not a free trip. */
function vendorMoney(value:unknown):number|null{
  if((typeof value!=="number"&&typeof value!=="string")||String(value).trim()==="")return null;
  const amount=Number(value);return Number.isFinite(amount)&&amount>=0?Math.round(amount*100)/100:null;
}

/** Upgrade only verified AMap photo CDNs; never permit mixed-content HTTP images. */
function safePhotoUrl(value:string):string|null {
  try{
    const url=new URL(value);
    if(url.username||url.password||url.port||[...url.searchParams.keys()].some(key=>["key","apikey","api_key","access_token"].includes(key.toLowerCase())))return null;
    if(url.protocol==="http:"&&["store.is.autonavi.com","aos-cdn-image.amap.com"].includes(url.hostname))url.protocol="https:";
    return url.protocol==="https:"?url.href:null;
  }catch{return null;}
}
function selectPhoto(photos:{url:string}[]|undefined){
  for(const photo of photos||[]){const url=safePhotoUrl(photo.url);if(url)return url;}
  return null;
}

const poiSchema = z.object({ id:z.string().min(1),name:z.string().min(1),location:z.string(),cityname:z.union([z.string(),z.array(z.string())]).optional(),adname:z.union([z.string(),z.array(z.string())]).optional(),address:z.union([z.string(),z.array(z.string())]).optional(),photos:z.array(z.object({url:z.string()})).optional() });
export type PoiResult = {location:AppStop["location"];image:AppStop["image"];candidates?:PlaceCandidate[];issue?:{code:string;message:string}};

async function amapJson(path:string,query:URLSearchParams,signal:AbortSignal) {
  for(let attempt=0;attempt<3;attempt++){
    let raw:unknown;
    try{raw=await queueAmap(path,signal,()=>providerJson(`https://restapi.amap.com/v3/${path}?${query}`,{},signal));}
    catch(error){
      signal.throwIfAborted();
      if(error instanceof ProviderError&&"retryable" in error&&error.retryable===true&&attempt<2){await waitRateLimitRetry(attempt,signal);continue;}
      throw error;
    }
    const response=z.object({status:z.coerce.string(),infocode:z.coerce.string().optional()}).safeParse(raw);
    if(!response.success)throw new ProviderError("AMAP_INVALID_RESPONSE","高德返回格式异常。",502);
    if(response.data.status==="1")return raw;
    const code=/^\d{5}$/.test(response.data.infocode||"")?response.data.infocode!:"UNKNOWN";
    const throttled=["10019","10020","10021"].includes(code);
    if(throttled&&attempt<2){await waitRateLimitRetry(attempt,signal);continue;}
    throw new ProviderError(`AMAP_${code}`,throttled
      ? `高德每秒请求频率（QPS）超限，有限重试后仍被拒绝（${code}）。请降低 AMAP_QPS 或检查账号是否有其他程序同时调用。`
      : `高德返回错误码 ${code}，请检查 Web 服务密钥、接口权限与调用配额。`,502);
  }
  throw new ProviderError("AMAP_RATE_LIMIT","高德请求频率超限。",502);
}
function candidateFromPoi(value:unknown,city:string):PlaceCandidate|null {
  const result=poiSchema.safeParse(value);if(!result.success)return null;
  const poi=result.data,location=poiCoordinates(poi);
  const normalizedCity=(value:string)=>normalizePoiName(value).replace(/市$/,"");
  if(!location||typeof poi.cityname!=="string"||normalizedCity(poi.cityname)!==normalizedCity(city))return null;
  const photo=selectPhoto(poi.photos);
  const business=z.object({biz_ext:z.object({rating:z.unknown().optional()})}).safeParse(value);
  const rating=business.success?vendorMoney(business.data.biz_ext.rating):null;
  return {...(rating!==null&&rating>0&&rating<=5?{rating}:{}),id:poi.id,name:poi.name,city:poi.cityname,district:typeof poi.adname==="string"?poi.adname:"",address:typeof poi.address==="string"?poi.address:"",location:{...location,matchedName:poi.name},image:photo?{url:photo,attribution:"高德 POI 图片",sourceUrl:`https://www.amap.com/place/${encodeURIComponent(poi.id)}`}:null};
}
export async function searchPlaceCandidates(queryText:string,city:string,signal:AbortSignal):Promise<PlaceCandidate[]> {
  if(!process.env.AMAP_API_KEY)throw new ProviderError("AMAP_NOT_CONFIGURED","请配置高德 Web 服务密钥。",503);
  const query=new URLSearchParams({key:process.env.AMAP_API_KEY,keywords:queryText,city,citylimit:"true",offset:"20",page:"1",extensions:"all"});
  const raw=await amapJson("place/text",query,signal);
  const data=z.object({pois:z.array(z.unknown()).max(50)}).safeParse(raw);
  if(!data.success)throw new ProviderError("AMAP_INVALID_POI","高德地点数据格式异常。",502);
  const candidates=data.data.pois.flatMap(item=>{const candidate=candidateFromPoi(item,city);return candidate?[candidate]:[];});
  return [...new Map(candidates.map(c=>[c.id,c])).values()];
}
export async function resolvePlaceId(id:string,city:string,signal:AbortSignal):Promise<PlaceCandidate> {
  if(!process.env.AMAP_API_KEY)throw new ProviderError("AMAP_NOT_CONFIGURED","请配置高德 Web 服务密钥。",503);
  const query=new URLSearchParams({key:process.env.AMAP_API_KEY,id,extensions:"all"});
  const raw=await amapJson("place/detail",query,signal);
  const data=z.object({pois:z.array(z.unknown()).max(50)}).safeParse(raw);
  const candidate=data?.success?data.data.pois.map(p=>candidateFromPoi(p,city)).find(c=>c?.id===id):null;
  if(!candidate)throw new ProviderError("INVALID_PLACE_SELECTION","所选地点已不可用、缺少有效坐标或不在本次目的地城市内，请重新搜索。",422);
  return candidate;
}
export async function findPoi(name:string,city:string,signal:AbortSignal):Promise<PoiResult> {
  if(!process.env.AMAP_API_KEY)return {location:null,image:null,issue:{code:"AMAP_NOT_CONFIGURED",message:"高德 Web 服务密钥未配置。"}};
  const candidates:PoiCandidate[]=[];
  let match:ReturnType<typeof selectPoi>={status:"not_found"};
  for(const keywords of poiQueries(name)) {
    const query=new URLSearchParams({key:process.env.AMAP_API_KEY,keywords,city,citylimit:"true",offset:"20",page:"1",extensions:"all"});
    const raw=await amapJson("place/text",query,signal);
    const data=z.object({pois:z.array(z.unknown()).max(50)}).safeParse(raw);
    if(!data.success)throw new ProviderError("AMAP_INVALID_POI","高德地点数据格式异常。",502);
    for(const item of data.data.pois){const parsed=poiSchema.safeParse(item);if(parsed.success)candidates.push(parsed.data);}
    match=selectPoi(name,city,candidates);
    if(match.status!=="not_found")break;
  }
  if(match.status!=="matched")return {location:null,image:null,candidates:[...new Map(candidates.flatMap(p=>{const candidate=candidateFromPoi(p,city);return candidate?[[candidate.id,candidate] as const]:[];})).values()].slice(0,8),issue:{code:match.status==="ambiguous"?"POI_AMBIGUOUS":"POI_NOT_FOUND",message:match.status==="ambiguous"?"存在多个相近的同城地点，暂未自动选定。":"未找到名称、城市及坐标均可信的高德地点。"}};
  const photo=selectPhoto(match.poi.photos);
  return {location:{...match.location,matchedName:match.poi.name},image:photo?{url:photo,attribution:"高德 POI 图片",sourceUrl:`https://www.amap.com/place/${encodeURIComponent(match.poi.id)}`}:null};
}
export async function findRoute(from:AppStop,to:AppStop,signal:AbortSignal,options:{mode:TransportMode;city:string;date?:string|null;time?:string}={mode:"driving",city:""}):Promise<Leg> {
  const empty:Leg={from:from.id,to:to.id,mode:options.mode,requestedMode:options.mode,minutes:null,meters:null,polyline:"",fetchedAt:null,status:"unavailable",departureDate:options.date??null,departureTime:options.time};
  if(!process.env.AMAP_API_KEY||!from.location||!to.location)return {...empty,unavailableReason:!process.env.AMAP_API_KEY?"地图服务未配置":"起点或终点位置尚未核实"};
  const query=new URLSearchParams({key:process.env.AMAP_API_KEY,origin:`${from.location.longitude},${from.location.latitude}`,destination:`${to.location.longitude},${to.location.latitude}`,extensions:"base"});
  if(options.mode==="transit"){
    if(!options.city)throw new ProviderError("TRANSIT_CITY_REQUIRED","公共交通路线需要目的地城市。",400);
    query.set("city",options.city);query.set("cityd",options.city);query.set("strategy","0");query.set("extensions","all");
    if(options.date)query.set("date",options.date);
    if(options.time)query.set("time",options.time);
    const raw=await amapJson("direction/transit/integrated",query,signal);
    let transit:Leg;
    try{transit=parseTransit(raw,empty);}catch{throw new ProviderError("AMAP_INVALID_TRANSIT","高德公共交通路线数据格式异常。",502);}
    if(transit.status==="verified")return transit;
    // A short trip may legitimately have no bus/metro scheme. Query walking; never invent its duration.
    const walkRaw=await amapJson("direction/walking",query,signal);
    const paths=z.object({route:z.object({paths:z.array(z.object({distance:z.coerce.number().nonnegative().finite(),duration:z.coerce.number().nonnegative().finite(),steps:z.array(z.object({polyline:z.string().optional()})).optional()}))})}).safeParse(walkRaw);
    if(!paths.success)throw new ProviderError("AMAP_INVALID_WALKING","高德步行路线数据格式异常。",502);
    const walking=paths.data.route.paths.find(p=>p.distance>0&&p.distance<=2500&&p.duration>0&&p.duration<=3600);
    if(walking){const duration=Math.ceil(walking.duration/60);return {...empty,mode:"walking",minutes:duration,meters:walking.distance,polyline:(walking.steps||[]).map(s=>s.polyline||"").filter(Boolean).join(";"),steps:[{mode:"walking",instruction:"步行前往下一站",minutes:duration}],status:"verified",farePerPersonCny:0,fetchedAt:new Date().toISOString()};}
    return {...empty,unavailableReason:"未查询到可用公交/地铁方案，也没有符合短途范围的步行路线"};
  }
  query.set("extensions","all");
  const raw=await amapJson("direction/driving",query,signal);
  const parsed=z.object({route:z.object({taxi_cost:z.unknown().optional(),paths:z.array(z.object({distance:z.union([z.string(),z.number()]),duration:z.union([z.string(),z.number()]),steps:z.array(z.object({polyline:z.string()})).optional()}))})}).safeParse(raw);
  if(!parsed.success)throw new ProviderError("AMAP_INVALID_ROUTE","高德路线数据格式异常。",502);
  const route=parsed.data.route.paths[0];
  if(!route||String(route.duration).trim()===""||String(route.distance).trim()===""||!Number.isFinite(Number(route.duration))||!Number.isFinite(Number(route.distance))||Number(route.duration)<0||Number(route.distance)<0)return empty;
  return {...empty,minutes:Math.ceil(Number(route.duration)/60),meters:Number(route.distance),taxiFareCny:vendorMoney(parsed.data.route.taxi_cost),polyline:(route.steps||[]).map(s=>s.polyline).join(";"),steps:[{mode:"driving",instruction:`打车前往 ${to.name}`,minutes:Math.ceil(Number(route.duration)/60)}],fetchedAt:new Date().toISOString(),status:"verified"};
}
