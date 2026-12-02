import type {Leg} from "@/shared/app";
import {transportCostCny,taxiCountFor} from "@/shared/costs";
export function RouteLegDetails({leg,travelers=1}:{leg:Leg|undefined;travelers?:number}){
  if(!leg||leg.status!=="verified")return <div className="route-leg">前往下一站：{leg?.mode==="transit"?"公共交通":"驾车"}路线或交通耗时未知{leg?.unavailableReason?`（${leg.unavailableReason}）`:""}</div>;
  const lines=leg.steps?.filter(step=>step.mode==="transit")||[];
  const cost=transportCostCny(leg,travelers);
  return <div className="route-leg"><strong>{leg.mode==="driving"?"打车":leg.mode==="walking"?"步行":"公共交通"} · 约 {leg.minutes} 分钟</strong>{lines.length?<ul>{lines.map((step,index)=><li key={index}>{step.instruction.replace(/（约\s*\d+\s*站）/g,"")}</li>)}</ul>:leg.mode!=="driving"?<p>{leg.steps?.length&&leg.steps.every(step=>step.mode==="walking")?"步行前往下一站":"暂无线路及上下车站信息"}</p>:null}{cost!==null&&leg.mode!=="walking"&&<p>{leg.mode==="driving"?`参考打车费（${taxiCountFor(travelers)}辆车）`:`参考交通费（${travelers}人）`}约 ¥{cost.toLocaleString("zh-CN")}</p>}</div>;
}
