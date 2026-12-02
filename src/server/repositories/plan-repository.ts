import "server-only";
import type {SavedPlan} from "@/shared/app";
import {getRecord,putRecord} from "@/server/storage/store";
import {RequestError} from "@/server/http/request";
export async function ownedPlan(id: string, owner: string) {
  const record = await getRecord<SavedPlan>(`plan:${id}`);
  if (!record || record.owner !== owner || record.kind !== "plan") throw new RequestError("NOT_FOUND", "计划不存在。", 404);
  return record;
}
export async function savePlan(plan: SavedPlan, owner: string, revision: number) {
  plan.updatedAt = new Date().toISOString();
  if (!await putRecord(`plan:${plan.id}`, "plan", owner, plan, revision)) throw new RequestError("VERSION_CONFLICT", "行程已更新，请重新打开最新版本后操作。", 409);
  return plan;
}
