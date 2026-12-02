import "server-only";
import { setTimeout as delay } from "node:timers/promises";

type Clock = { now:()=>number; wait:(ms:number,signal:AbortSignal)=>Promise<void> };
function createAmapQueue(clock:Clock={now:Date.now,wait:async(ms,signal)=>{await delay(ms,undefined,{signal});}}) {
  const queues=new Map<string,{tail:Promise<void>;nextStart:number}>();
  return async function enqueue<T>(service:string,interval:number,signal:AbortSignal,action:()=>Promise<T>):Promise<T>{
    let queue=queues.get(service);
    if(!queue){queue={tail:Promise.resolve(),nextStart:0};queues.set(service,queue);}
    const state=queue;
    const task=state.tail.then(async()=>{
      signal.throwIfAborted();
      const remaining=state.nextStart-clock.now();
      if(remaining>0)await clock.wait(remaining,signal);
      signal.throwIfAborted();
      state.nextStart=clock.now()+interval;
      return action();
    });
    // A failed or cancelled request must not block the queue forever.
    state.tail=task.then(()=>{},()=>{});
    return task;
  };
}
const globalState=globalThis as typeof globalThis & {travelAmapQueue?:ReturnType<typeof createAmapQueue>};
export function queueAmap<T>(service:string,signal:AbortSignal,action:()=>Promise<T>){
  const configured=Number(process.env.AMAP_QPS || "1");
  const qps=Number.isFinite(configured)&&configured>0?Math.min(configured,50):1;
  // A small safety margin also avoids bursts on rolling one-second windows.
  return (globalState.travelAmapQueue??=createAmapQueue())(service,Math.ceil(1000/qps)+100,signal,action);
}
export async function waitRateLimitRetry(attempt:number,signal:AbortSignal){
  await delay(1200*2**attempt,undefined,{signal});
}
