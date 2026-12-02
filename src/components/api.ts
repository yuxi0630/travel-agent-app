"use client";
import {userError} from "@/shared/user-error";
import type {SavedPlan} from "@/shared/app";
import {chatStreamEventSchema,type ChatUpdate} from "@/shared/chat-stream";
import {readSse} from "@/shared/sse";
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api/app/${path}`, { method, headers: body === undefined ? undefined : { "Content-Type":"application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal:AbortSignal.timeout(280000), cache:"no-store" });
  let value;
  try{value=await response.json();}catch{throw new Error(response.ok?"服务返回内容异常，请稍后重试。":"请求失败，请稍后重试。你的填写内容不会被清空。");}
  if(!value||typeof value!=="object")throw new Error("服务返回内容异常，请稍后重试。");
  if (!value.ok) throw new Error(userError(value.error?.message));
  return value.data as T;
}

export async function streamChat(planId:string,text:string,baseVersion:number,signal:AbortSignal,onUpdate:(event:ChatUpdate)=>void):Promise<SavedPlan>{
  const combined=AbortSignal.any([signal,AbortSignal.timeout(280000)]);
  try{
    const response=await fetch(`/api/app/plans/${planId}/chat`,{
      method:"POST",headers:{"Content-Type":"application/json",Accept:"text/event-stream"},
      body:JSON.stringify({text,baseVersion}),signal:combined,cache:"no-store",
    });
    if(!response.ok){
      const value=await response.json();throw new Error(userError(value.error?.message));
    }
    if(!response.body||!response.headers.get("content-type")?.includes("text/event-stream"))throw new Error("未收到有效的 AI 流式响应，请重试。");
    for await(const frame of readSse(response.body,combined,{eventChars:8_000_000,totalBytes:16_000_000})){
      let parsed:unknown;try{parsed=JSON.parse(frame.data);}catch{throw new Error("AI 响应事件格式异常，请重试。");}
      const result=chatStreamEventSchema.safeParse(parsed);
      if(!result.success)throw new Error("AI 响应事件格式异常，请重试。");
      const event=result.data;
      if(event.type!==frame.event)throw new Error("AI 响应事件格式异常，请重试。");
      if(event.type==="error")throw new Error(userError(event.error.message));
      if(event.type==="done"){
        if(event.plan.id!==planId)throw new Error("返回的行程不匹配，请刷新后重试。");
        return event.plan;
      }
      onUpdate(event);
    }
    throw new Error("连接已中断，回复尚未确认完成，请刷新后重试。");
  }catch(error){
    if(combined.aborted)throw new Error(signal.aborted?"已停止接收回复，刷新可核对保存状态。":"AI 对话超时，请刷新后重试。");
    if(error instanceof TypeError)throw new Error("AI 对话连接中断，请刷新后重试。");
    if(error instanceof Error)throw error;
    throw new Error("AI 回复接收失败，请重试。");
  }
}
