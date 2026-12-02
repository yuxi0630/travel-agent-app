import "server-only";
import {z} from "zod";
import {RequestError} from "./request";
import {ProviderError} from "@/server/providers/errors";

export function publicError(error:unknown,signal:AbortSignal){
  const known=error instanceof RequestError||error instanceof ProviderError;
  const validation=error instanceof z.ZodError||error instanceof SyntaxError;
  return {
    code:known?error.code:validation?"INVALID_INPUT":signal.aborted?"TIMEOUT":"INTERNAL_ERROR",
    message:known?error.message:validation?"输入或 AI 返回内容未通过校验，请检查后重试。":signal.aborted?"请求超时或已取消，请重试。":"服务暂时不可用，请稍后重试。",
    status:known?error.status:validation?400:signal.aborted?504:500,
  };
}
