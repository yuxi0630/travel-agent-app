import {z} from "zod";
import type {SavedPlan} from "./app";

export const chatProgressSchema=z.enum(["understanding","searching","planning","validating","saving"]);
export const chatStreamEventSchema=z.discriminatedUnion("type",[
  z.object({type:z.literal("progress"),stage:chatProgressSchema,message:z.string().max(300)}),
  z.object({type:z.literal("delta"),text:z.string().max(8000)}),
  z.object({type:z.literal("done"),plan:z.custom<SavedPlan>(value=>{
    if(!value||typeof value!=="object")return false;
    const plan=value as SavedPlan;
    return typeof plan.id==="string"&&Number.isInteger(plan.version)&&Array.isArray(plan.days)&&Array.isArray(plan.messages)&&!!plan.requirements;
  })}),
  z.object({type:z.literal("error"),error:z.object({code:z.string(),message:z.string()}),requestId:z.string()}),
]);
export type ChatStreamEvent=z.infer<typeof chatStreamEventSchema>;
export type ChatUpdate=Extract<ChatStreamEvent,{type:"progress"|"delta"}>;

/** Only the answer string of the prescribed JSON object is exposed, never partial JSON or change drafts. */
export function answerPrefix(json:string):string{
  const match=/^\s*\{\s*"kind"\s*:\s*"answer"\s*,\s*"answer"\s*:\s*"/.exec(json);
  if(!match)return "";
  let output="";
  const escapes:Record<string,string>={'"':'"',"\\":"\\","/":"/",b:"\b",f:"\f",n:"\n",r:"\r",t:"\t"};
  for(let i=match[0].length;i<json.length;i++){
    const char=json[i];if(char==='"')break;
    if(char==="\\"){
      const escape=json[++i];if(escape===undefined)break;
      if(escape==="u"){
        const hex=json.slice(i+1,i+5);if(!/^[\da-f]{4}$/i.test(hex))break;
        output+=String.fromCharCode(parseInt(hex,16));i+=4;
      }else if(escape in escapes)output+=escapes[escape];else break;
    }else{if(char.charCodeAt(0)<32)break;output+=char;}
  }
  // Do not render half of a surrogate pair when a model chunk splits an escaped emoji.
  const last=output.charCodeAt(output.length-1);
  return last>=0xd800&&last<=0xdbff?output.slice(0,-1):output;
}
