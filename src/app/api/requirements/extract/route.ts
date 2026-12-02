import { extractionInputSchema } from "@/shared/contracts";
import { extractRequirements, ProviderError } from "@/server/providers/deepseek";
import { requireUser } from "@/server/auth/session";
import { limit } from "@/server/http/limit";
import { readJson, RequestError } from "@/server/http/request";
export const runtime = "nodejs";
export async function POST(request: Request) {
  const requestId = crypto.randomUUID(); const headers = { "Cache-Control":"no-store" };
  try {
    const raw = await readJson(request); const user = await requireUser(); limit(`extract:${user.id}`,10);
    const input = extractionInputSchema.safeParse(raw);
    if (!input.success) throw new RequestError("INVALID_INPUT","请输入有效需求，每项最多12000字符。",400);
    const data = await extractRequirements(input.data.text,input.data.specialRequirements);
    return Response.json({ok:true,data,requestId},{headers});
  } catch(error) {
    const known = error instanceof ProviderError || error instanceof RequestError;
    return Response.json({ok:false,error:{code:known?error.code:"INTERNAL_ERROR",message:known?error.message:"请求失败，请稍后重试。"},requestId},{status:known?error.status:500,headers});
  }
}
