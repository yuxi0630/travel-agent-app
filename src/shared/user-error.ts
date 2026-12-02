import {z} from "zod";
const fields:Record<string,string>={destination:"目的地",origin:"出发城市",startDate:"出发日期",days:"旅行天数",travelers:"出行人数",budgetCny:"总预算",interests:"兴趣",specialRequirements:"特殊要求",originalRequest:"旅行需求",taxiCount:"车辆数",transportMode:"出行方式",name:"用户名",email:"邮箱",password:"密码"};
export function userError(error:unknown,fallback="请求失败，请稍后重试。"):string {
  if(error instanceof z.ZodError){return [...new Set(error.issues.map(issue=>/[\u4e00-\u9fff]/.test(issue.message)?issue.message:`请检查${fields[String(issue.path[0])]||"填写内容"}`))].join("；");}
  const message=typeof error==="string"?error:error instanceof Error?error.message:"";
  if(!message)return fallback;
  // Older responses may embed a validation issue array as the error message.
  if(/^[\s]*[\[{]/.test(message)){
    try{const value=JSON.parse(message);if(Array.isArray(value))return [...new Set(value.map(item=>typeof item?.message==="string"&&/[\u4e00-\u9fff]/.test(item.message)?item.message:`请检查${fields[String(item?.path?.[0])]||"填写内容"}`))].join("；")||fallback;}catch{}
    return fallback;
  }
  if(!/[\u4e00-\u9fff]/.test(message))return fallback;
  return message.replace(/[（(][A-Z][A-Z0-9_]*(?:[：:]\s*\d+)?[）)]/g,"").replace(/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/g,"").trim()||fallback;
}
