import "server-only";
import {z} from "zod";
import type {Message} from "./planning-model";
import {ProviderError} from "./errors";
import {readSse} from "@/shared/sse";

const chunkSchema=z.object({choices:z.array(z.object({index:z.number(),finish_reason:z.string().nullable().optional(),delta:z.object({content:z.string().nullable().optional(),tool_calls:z.array(z.unknown()).optional()})}))});

/** Streaming JSON is restricted to the no-tools chat intent/answer call. */
export async function streamPlanningJson(messages:Message[],signal:AbortSignal,onContent:(content:string)=>void):Promise<Message>{
  const key=process.env.DEEPSEEK_API_KEY;
  if(!key)throw new ProviderError("NOT_CONFIGURED","请在服务端配置 DeepSeek API Key。",503);
  const controller=new AbortController(),combined=AbortSignal.any([signal,controller.signal,AbortSignal.timeout(120000)]);
  try{
    const response=await fetch("https://api.deepseek.com/chat/completions",{
      method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${key}`,Accept:"text/event-stream"},
      body:JSON.stringify({model:process.env.DEEPSEEK_MODEL||"deepseek-chat",messages,temperature:0,max_tokens:32768,response_format:{type:"json_object"},stream:true,thinking:{type:"disabled"}}),
      signal:combined,cache:"no-store",redirect:"error",
    });
    if(!response.ok)throw new ProviderError("UPSTREAM_ERROR","AI 服务暂时不可用，请检查配置、配额后重试。",502);
    if(!response.body||!response.headers.get("content-type")?.includes("text/event-stream"))throw new ProviderError("INVALID_MODEL_STREAM","AI 未返回有效的流式响应，请重试。",502);
    let content="",finished=false,done=false;
    for await(const frame of readSse(response.body,combined)){
      if(frame.data==="[DONE]"){done=true;break;}
      const chunk=chunkSchema.parse(JSON.parse(frame.data));
      const choice=chunk.choices.find(c=>c.index===0);if(!choice)continue;
      if(choice.delta.tool_calls?.length)throw new ProviderError("UNEXPECTED_TOOL_CALL","非搜索阶段不允许调用工具。",502);
      if(finished&&choice.delta.content)throw new Error("Content after finish");
      if(choice.delta.content){content+=choice.delta.content;if(content.length>200000)throw new ProviderError("MODEL_OUTPUT_TRUNCATED","AI 回复超出长度限制，请重试。",502);onContent(content);}
      if(choice.finish_reason){
        if(choice.finish_reason==="length")throw new ProviderError("MODEL_OUTPUT_TRUNCATED","AI 回复超出长度限制，请重试。",502);
        if(choice.finish_reason!=="stop")throw new ProviderError("INVALID_MODEL_OUTPUT","AI 未能完整生成回复，请重试。",502);
        finished=true;
      }
    }
    if(!done||!finished||!content.trim())throw new ProviderError("INCOMPLETE_MODEL_STREAM","AI 回复中断或未完整生成，请重试。",502);
    return {role:"assistant",content};
  }catch(error){
    if(error instanceof ProviderError)throw error;
    if(combined.aborted)throw new ProviderError("UPSTREAM_TIMEOUT","AI 请求超时或已取消，请重试。",504);
    throw new ProviderError("INVALID_MODEL_STREAM","AI 流式响应异常，请稍后重试。",502);
  }finally{controller.abort();}
}
