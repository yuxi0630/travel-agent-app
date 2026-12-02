import type {SavedPlan} from "@/shared/app";
import {isKnownAmount,summarizeCosts} from "@/shared/costs";
export function CostTag({amount}:{amount:number|null|undefined}){
  return isKnownAmount(amount)?<strong>约 ¥{amount.toLocaleString("zh-CN")}</strong>:null;
}
export function PlanCostSummary({plan}:{plan:SavedPlan}){
  const costs=summarizeCosts(plan),budget=plan.requirements.budgetCny;
  if(costs.totalCny===null&&budget===null)return null;
  return <section className="summary-grid">{costs.totalCny!==null&&<article className="panel"><small>已知费用（仅交通费和门票）</small><h2>¥{costs.totalCny.toLocaleString("zh-CN")}</h2></article>}{budget!==null&&<article className="panel"><small>旅行总预算</small><h2>¥{budget.toLocaleString("zh-CN")}</h2></article>}</section>;
}
