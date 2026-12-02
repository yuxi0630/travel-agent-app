"use client";
import {userError} from "@/shared/user-error";
import {useEffect,useRef,useState} from "react";
import type {AppDay,Leg} from "@/shared/app";
import {api} from "./api";
type MapCoordinate = [number, number];
function mapCoordinate(value: {longitude:number;latitude:number}|null|undefined): MapCoordinate|null {
  return value && Number.isFinite(value.longitude) && Number.isFinite(value.latitude) && Math.abs(value.longitude)<=180 && Math.abs(value.latitude)<=85.05112878 ? [value.longitude,value.latitude] : null;
}
function interactiveMapData(day:AppDay,legs:Leg[]) {
  const markers=day.stops.flatMap((stop,index)=>{const position=mapCoordinate(stop.location);return position?[{id:stop.id,name:stop.name,number:index+1,position}]:[];});
  const paths:{path:MapCoordinate[];verified:boolean}[]=[];
  for(let i=1;i<day.stops.length;i++) {
    const from=day.stops[i-1],to=day.stops[i],a=mapCoordinate(from.location),b=mapCoordinate(to.location);
    if(!a||!b)continue;
    const leg=legs.find(l=>l.from===from.id&&l.to===to.id);
    const points=leg?.status==="verified"?leg.polyline.split(";").filter(s=>s.trim()).map(token=>{const values=token.split(",");return values.length===2&&values.every(v=>v.trim())?mapCoordinate({longitude:Number(values[0]),latitude:Number(values[1])}):null;}):[];
    const valid=points.length>=2&&points.every((p):p is MapCoordinate=>p!==null);
    paths.push({path:valid?points as MapCoordinate[]:[a,b],verified:valid});
  }
  return {markers,paths};
}

type Overlay=object;
type MapInstance={add:(overlays:Overlay[])=>void;setFitView:(overlays?:Overlay[],immediately?:boolean,padding?:number[],maxZoom?:number)=>void;zoomIn:()=>void;zoomOut:()=>void;destroy:()=>void;on:(event:string,callback:()=>void)=>void};
type AMapSDK={Map:new(container:HTMLElement,options:object)=>MapInstance;Marker:new(options:object)=>Overlay;Polyline:new(options:object)=>Overlay};
declare global {interface Window {AMap?:AMapSDK;_AMapSecurityConfig?:{serviceHost:string}}}
let sdkPromise:Promise<AMapSDK>|null=null;
function loadMap():Promise<AMapSDK> {
  if(window.AMap)return Promise.resolve(window.AMap);
  if(sdkPromise)return sdkPromise;
  sdkPromise=(async()=>{
    const config=await api<{key:string}>("map-config");
    window._AMapSecurityConfig={serviceHost:`${window.location.origin}/_AMapService`};
    return new Promise<AMapSDK>((resolve,reject)=>{
      const script=document.createElement("script");
      const timeout=window.setTimeout(()=>fail(),20000);
      function fail(){window.clearTimeout(timeout);script.remove();reject(new Error("交互地图加载失败，请检查网络或地图授权后重试。"));}
      script.async=true;script.src=`https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(config.key)}`;
      script.onerror=fail;script.onload=()=>{window.clearTimeout(timeout);if(window.AMap)resolve(window.AMap);else fail();};
      document.head.appendChild(script);
    });
  })().catch(error=>{sdkPromise=null;throw error;});
  return sdkPromise;
}
export function InteractiveMap({day,legs}:{day:AppDay;legs:Leg[]}) {
  const container=useRef<HTMLDivElement>(null),instance=useRef<MapInstance|null>(null);
  const [error,setError]=useState(""),[ready,setReady]=useState(false),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let disposed=false;let map:MapInstance|null=null;setError("");setReady(false);
    const data=interactiveMapData(day,legs);
    if(!data.markers.length){setError("当天暂无已定位的景点，确认地点后即可查看地图。");return;}
    loadMap().then(AMap=>{
      if(disposed||!container.current)return;
      map=new AMap.Map(container.current,{center:data.markers[0].position,zoom:13,viewMode:"2D",dragEnable:true,zoomEnable:true,scrollWheel:true,touchZoom:true,resizeEnable:true});instance.current=map;
      const overlays:Overlay[]=[...data.markers.map(marker=>{
        const content=document.createElement("button");content.type="button";content.className="interactive-map-marker";content.textContent=String(marker.number);content.title=marker.name;content.setAttribute("aria-label",`${marker.number}. ${marker.name}`);
        content.onclick=()=>document.getElementById(`stop-${marker.id}`)?.scrollIntoView({behavior:"smooth",block:"center"});
        return new AMap.Marker({position:marker.position,content,anchor:"center",title:marker.name});
      }),...data.paths.map(route=>new AMap.Polyline({path:route.path,strokeColor:route.verified?"#176b58":"#ba741e",strokeWeight:5,strokeOpacity:.85,strokeStyle:route.verified?"solid":"dashed",strokeDasharray:[9,7],lineJoin:"round",zIndex:40}))];
      map.add(overlays);map.setFitView(overlays,true,[50,50,50,50],15);setReady(true);
    }).catch(e=>{if(!disposed)setError(userError(e,"地图暂不可用"));});
    return()=>{disposed=true;map?.destroy();instance.current=null;};
  },[day,legs,attempt]);
  return <figure className="interactive-map-figure"><div className="interactive-map-wrap"><div ref={container} className="interactive-map" aria-label={`第 ${day.dayNumber} 天交互路线地图`}/>{!ready&&!error&&<div className="map-overlay" role="status">正在加载交互地图…</div>}{error&&<div className="map-overlay" role="status"><p>{error}</p><button className="secondary" onClick={()=>setAttempt(n=>n+1)}>重新加载</button></div>}{ready&&<div className="map-controls no-print"><button aria-label="放大地图" onClick={()=>instance.current?.zoomIn()}>＋</button><button aria-label="缩小地图" onClick={()=>instance.current?.zoomOut()}>−</button><button onClick={()=>instance.current?.setFitView(undefined,false,[50,50,50,50],15)}>查看全程</button></div>}</div></figure>;
}
