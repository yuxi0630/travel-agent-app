import "server-only";
import type {ChatStreamEvent} from "@/shared/chat-stream";
import {publicError} from "./public-error";

export function chatStreamResponse(signal:AbortSignal,requestId:string,work:(emit:(event:ChatStreamEvent)=>void,signal:AbortSignal)=>Promise<void>):Response{
  const cancel=new AbortController(),combined=AbortSignal.any([signal,cancel.signal]),encoder=new TextEncoder();
  let closed=false,heartbeat:ReturnType<typeof setInterval>|undefined,cleanup=()=>{};
  const body=new ReadableStream<Uint8Array>({
    start(controller){
      const emit=(event:ChatStreamEvent)=>{if(!closed)controller.enqueue(encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));};
      const close=()=>{if(closed)return;closed=true;cleanup();controller.close();};
      const fail=(error:unknown)=>{
        const {code,message}=publicError(error,combined);emit({type:"error",error:{code,message},requestId});close();
      };
      const abort=()=>fail(combined.reason);
      cleanup=()=>{if(heartbeat)clearInterval(heartbeat);combined.removeEventListener("abort",abort);};
      combined.addEventListener("abort",abort,{once:true});
      heartbeat=setInterval(()=>{if(!closed)controller.enqueue(encoder.encode(": keep-alive\n\n"));},15000);
      if(combined.aborted){abort();return;}
      void Promise.resolve().then(()=>{combined.throwIfAborted();return work(emit,combined);}).then(close,fail);
    },
    cancel(){closed=true;cleanup();cancel.abort();},
  });
  return new Response(body,{headers:{"Content-Type":"text/event-stream; charset=utf-8","Cache-Control":"no-store, no-transform","X-Accel-Buffering":"no","X-Content-Type-Options":"nosniff"}});
}
