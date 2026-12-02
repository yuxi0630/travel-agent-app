import {requireUser} from "@/server/auth/session";
import {limit} from "@/server/http/limit";
export const runtime="nodejs";
// AMap's security-code proxy. Only authenticated SDK requests to fixed upstream hosts.
export async function GET(request:Request,{params}:{params:Promise<{path:string[]}>}) {
  try {
    const user=await requireUser();limit(`map-sdk:${user.id}`,200);
    const path=(await params).path.join("/");
    if(!/^(v3\/[a-zA-Z0-9/_-]+|v4\/map\/styles)$/.test(path))return new Response(null,{status:404});
    if(!process.env.AMAP_JS_API_KEY||!process.env.AMAP_JS_SECURITY_CODE)return new Response(null,{status:503});
    // SDK telemetry is optional and loaded as a script. Do not forward a JSON or
    // binary logging response as executable content; map/data requests still proxy normally.
    if(path==="v3/log/init")return new Response("void 0;",{headers:{"Content-Type":"application/javascript; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
    const url=new URL(`https://${path==="v4/map/styles"?"webapi":"restapi"}.amap.com/${path}`);
    url.search=new URL(request.url).search;
    url.searchParams.set("key",process.env.AMAP_JS_API_KEY);
    url.searchParams.set("jscode",process.env.AMAP_JS_SECURITY_CODE);
    const response=await fetch(url,{signal:AbortSignal.any([request.signal,AbortSignal.timeout(15000)]),redirect:"error",cache:"no-store"});
    if(!response.ok)return new Response(null,{status:502});
    return new Response(response.body,{headers:{"Content-Type":response.headers.get("Content-Type")||"application/octet-stream","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
  } catch {return new Response(null,{status:403});}
}
