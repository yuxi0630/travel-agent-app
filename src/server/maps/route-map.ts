import "server-only";
import type {AppDay,AppStop,Leg} from "@/shared/app";

type Point={x:number;y:number};
type Coordinate={longitude:number;latitude:number};
export type RouteMapLayout={
  width:number;height:number;zoom:number;center:Coordinate;
  markers:{id:string;name:string;number:number;point:Point}[];
  paths:{from:string;to:string;kind:"route"|"schematic";points:Point[]}[];
};
const WIDTH=750,HEIGHT=450,PADDING=35;
const validCoordinate=(point:Coordinate|null|undefined):point is Coordinate=>!!point&&Number.isFinite(point.longitude)&&Number.isFinite(point.latitude)&&Math.abs(point.longitude)<=180&&Math.abs(point.latitude)<=85.05112878;

// AMap GCJ-02 coordinates are projected onto the same 256px Web Mercator grid as its static base map.
function world(point:Coordinate):Point{
  const sin=Math.sin(point.latitude*Math.PI/180);
  return {x:(point.longitude+180)/360*256,y:(.5-Math.log((1+sin)/(1-sin))/(4*Math.PI))*256};
}
function coordinate(point:Point):Coordinate{
  const longitude=((point.x/256*360)%360+360)%360-180;
  const latitude=Math.atan(Math.sinh(Math.PI*(1-2*point.y/256)))*180/Math.PI;
  return {longitude:Number(longitude.toFixed(6)),latitude:Number(latitude.toFixed(6))};
}
const nearestX=(x:number,anchor:number)=>x+Math.round((anchor-x)/256)*256;

/** An invalid coordinate breaks a path: never skip it and silently bridge the gap as a verified route. */
function parsePolyline(polyline:string):Coordinate[]{
  const result:Coordinate[]=[];
  for(const token of polyline.split(";")){
    if(!token.trim())continue;
    const parts=token.split(",");if(parts.length!==2||parts.some(p=>!p.trim()))return [];
    const point={longitude:Number(parts[0]),latitude:Number(parts[1])};if(!validCoordinate(point))return [];
    const last=result.at(-1);if(!last||last.longitude!==point.longitude||last.latitude!==point.latitude)result.push(point);
  }
  return result.length>=2?result:[];
}

function segmentDistance(point:Point,a:Point,b:Point){
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=dx||dy?Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/(dx*dx+dy*dy))):0;
  return (point.x-a.x-t*dx)**2+(point.y-a.y-t*dy)**2;
}
/** Pixel-space simplification preserves endpoints and visible bends; it never removes a whole long route. */
function simplify(points:Point[]):Point[]{
  if(points.length<3)return points;
  const radial:Point[]=[points[0]];
  for(let i=1;i<points.length-1;i++)if((points[i].x-radial.at(-1)!.x)**2+(points[i].y-radial.at(-1)!.y)**2>=1)radial.push(points[i]);
  radial.push(points.at(-1)!);
  const keep=new Set([0,radial.length-1]),stack:[number,number][]=[[0,radial.length-1]];
  while(stack.length){
    const [start,end]=stack.pop()!;let furthest=-1,distance=1;
    for(let i=start+1;i<end;i++){const d=segmentDistance(radial[i],radial[start],radial[end]);if(d>distance){distance=d;furthest=i;}}
    if(furthest!==-1){keep.add(furthest);stack.push([start,furthest],[furthest,end]);}
  }
  return [...keep].sort((a,b)=>a-b).map(i=>radial[i]);
}

export function buildRouteMap(day:AppDay,legs:Leg[]):RouteMapLayout|null{
  const stops=day.stops.map((stop,index)=>({stop,number:index+1})).filter((entry):entry is {stop:AppStop&{location:NonNullable<AppStop["location"]>};number:number}=>validCoordinate(entry.stop.location));
  if(!stops.length)return null;
  const paths:{from:string;to:string;kind:"route"|"schematic";coordinates:Coordinate[]}[]=[];
  for(let i=1;i<day.stops.length;i++){
    const from=day.stops[i-1],to=day.stops[i];
    if(!validCoordinate(from.location)||!validCoordinate(to.location))continue;
    const leg=legs.find(l=>l.from===from.id&&l.to===to.id);
    const route=leg?.status==="verified"?parsePolyline(leg.polyline):[];
    paths.push({from:from.id,to:to.id,kind:route.length?"route":"schematic",coordinates:route.length?route:[from.location,to.location]});
  }
  const anchor=world(stops[0].stop.location).x;
  const toWorld=(point:Coordinate)=>{const value=world(point);return {...value,x:nearestX(value.x,anchor)};};
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  const include=(point:Coordinate)=>{const p=toWorld(point);minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);};
  stops.forEach(s=>include(s.stop.location));paths.forEach(path=>path.coordinates.forEach(include));
  const zoom=maxX===minX&&maxY===minY?14:Math.max(1,Math.min(17,Math.floor(Math.log2(Math.min((WIDTH-2*PADDING)/(maxX-minX||1e-12),(HEIGHT-2*PADDING)/(maxY-minY||1e-12))))));
  const center=coordinate({x:(minX+maxX)/2,y:(minY+maxY)/2}),origin=world(center),scale=2**zoom;
  const project=(point:Coordinate):Point=>{const p=world(point);return {x:WIDTH/2+(nearestX(p.x,origin.x)-origin.x)*scale,y:HEIGHT/2+(p.y-origin.y)*scale};};
  return {width:WIDTH,height:HEIGHT,zoom,center,
    markers:stops.map(({stop,number})=>({id:stop.id,name:stop.name,number,point:project(stop.location)})),
    paths:paths.map(({coordinates,...path})=>({...path,points:simplify(coordinates.map(project))})),
  };
}

const xml=(value:string)=>value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,"").replace(/[<>&"']/g,char=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;","'":"&apos;"}[char]!));
const pixel=(value:number)=>Number(value.toFixed(2));
export function renderRouteMap(layout:RouteMapLayout,image:Uint8Array,type:"image/png"|"image/jpeg"|"image/gif"):string{
  const paths=layout.paths.map(path=>`<polyline points="${path.points.map(p=>`${pixel(p.x)},${pixel(p.y)}`).join(" ")}" fill="none" stroke="${path.kind==="route"?"#176b58":"#ba741e"}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"${path.kind==="schematic"?' stroke-dasharray="9 7"':""}/>`).join("");
  const markers=layout.markers.map(marker=>`<g transform="translate(${pixel(marker.point.x)},${pixel(marker.point.y)})"><title>${marker.number}. ${xml(marker.name)}</title><circle r="14" fill="#176b58" stroke="white" stroke-width="3"/><text y="1" fill="white" font-family="Arial,sans-serif" font-size="13" font-weight="bold" text-anchor="middle" dominant-baseline="middle">${marker.number}</text></g>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" role="img"><title>每日行程路线：绿色实线为高德路线概览，橙色虚线仅表示景点游览顺序</title><image width="${layout.width}" height="${layout.height}" href="data:${type};base64,${Buffer.from(image).toString("base64")}"/>${paths}${markers}</svg>`;
}
