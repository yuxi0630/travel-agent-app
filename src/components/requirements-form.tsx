"use client";
import {userError} from "@/shared/user-error";
import {taxiCountFor} from "@/shared/costs";
import { useEffect,useRef, useState } from "react";
import { requirementsSchema, type Requirements, type ApiResult, type TransportMode } from "@/shared/contracts";
import type { Preferences, SavedPlan } from "@/shared/app";
import { api } from "./api";
function TransportPreference({value,onChange,disabled=false}:{value:TransportMode;onChange:(mode:TransportMode)=>void;disabled?:boolean}){
  return <label>出行方式<select aria-label="出行方式" disabled={disabled} value={value} onChange={e=>onChange(e.target.value as TransportMode)}><option value="transit">公共交通</option><option value="driving">打车</option></select></label>;
}

function parseRequirementsDraft(raw:string|null):{requirements:Requirements;error:string}|null {
  if(!raw)return null;
  try {
    const value=JSON.parse(raw);
    const requirements=requirementsSchema.safeParse(value.requirements);
    if(!requirements.success)return null;
    return {requirements:requirements.data,error:typeof value.error==="string"?value.error:""};
  } catch { return null; }
}
const initial: Requirements = { originalRequest:"",destination:"",origin:"",transportMode:"transit",startDate:null,days:3,travelers:2,budgetCny:null,interests:[],specialRequirements:"" };
const tags = ["自然风光","城市漫步","当地美食","历史人文","艺术展览","亲子时光"];
export function RequirementsForm({ onPlan, preferences, page, onStart, authenticated, onRequireAuth,draftStorageKey="travel-agent:requirements-draft" }: { onPlan:(plan:SavedPlan)=>void; preferences:Preferences; page:boolean; onStart:()=>void; authenticated:boolean; onRequireAuth:()=>void;draftStorageKey?:string }) {
  const [text,setText] = useState(""); const [form,setForm] = useState(initial); const [confirmed,setConfirmed] = useState<Requirements|null>(null);
  const [customInterest,setCustomInterest]=useState("");const [customTags,setCustomTags]=useState<string[]>([]);const [interestError,setInterestError]=useState("");
  const [fieldErrors,setFieldErrors]=useState<Partial<Record<keyof Requirements,string>>>({});
  const destinationInput=useRef<HTMLInputElement>(null);
  const dateInput=useRef<HTMLInputElement>(null);
  const [busy,setBusy] = useState(""); const [error,setError] = useState("");
  const generating=useRef(false);
  useEffect(()=>{try{const draft=parseRequirementsDraft(sessionStorage.getItem(draftStorageKey));if(draft){setForm(draft.requirements);setText(draft.requirements.originalRequest);setConfirmed(draft.requirements);setError(draft.error||"已恢复上次填写的需求。若之前生成中断，可先到‘我的旅行’确认是否已保存行程。");}}catch{}},[draftStorageKey]);
  async function generate(){
    if(!confirmed||generating.current)return;
    generating.current=true;setBusy("正在生成，请稍后…");setError("");
    const requirements=structuredClone(confirmed);
    const remember=(error="")=>{try{sessionStorage.setItem(draftStorageKey,JSON.stringify({requirements,error}));}catch{}};
    remember();
    try{
      const plan=await api<SavedPlan>("plans","POST",{requirements,confirmed:true});
      if(!plan?.id||!Array.isArray(plan.days))throw new Error("生成结果不完整，请重试。你的需求已保留。");
      onPlan(plan);try{sessionStorage.removeItem(draftStorageKey);}catch{}
    }catch(error){const message=userError(error,"生成失败，请稍后重试。你的需求已保留。");remember(message);setError(message);}
    finally{generating.current=false;setBusy("");}
  }
  function update<K extends keyof Requirements>(key:K,value:Requirements[K]) { setForm(f=>({...f,[key]:value})); setConfirmed(null);setFieldErrors(errors=>({...errors,[key]:key==="days"&&(!Number.isInteger(value)||Number(value)<1||Number(value)>30)?"请填写正确的旅行天数":key==="travelers"&&(!Number.isInteger(value)||Number(value)<1||Number(value)>50)?"请填写正确的出行人数":undefined})); }
  function fieldHint(key:keyof Requirements){return fieldErrors[key]?<span id={`requirements-${key}-error`} className="requirements-field-error" role="alert">{fieldErrors[key]}</span>:null;}
  async function run(label:string, action:()=>Promise<void>) { setBusy(label); setError(""); try { await action(); } catch(e) { setError(userError(e,"请求失败")); } finally { setBusy(""); } }
  async function extract() { await run("正在理解你的想法…",async()=>{
    const response = await fetch("/api/requirements/extract",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text,specialRequirements:form.specialRequirements}),signal:AbortSignal.timeout(35000)});
    const result:ApiResult<Requirements> = await response.json(); if(!result.ok) throw new Error(result.error.message); setForm({...result.data,transportMode:result.data.transportMode??form.transportMode??"transit",taxiCount:taxiCountFor(result.data.travelers)}); setConfirmed(null);
  }); }
  function addInterest(){
    const interest=customInterest.trim();if(!interest||busy)return;
    if(interest.length>60){setInterestError("每个兴趣最多 60 个字符");return;}
    if(!form.interests.includes(interest)&&form.interests.length>=20){setInterestError("最多选择 20 个兴趣");return;}
    setCustomTags(current=>Array.from(new Set([...current,interest])));
    update("interests",Array.from(new Set([...form.interests,interest])));setCustomInterest("");setInterestError("");
  }
  function confirm() {
    setError("");
    const result=requirementsSchema.safeParse({...form,originalRequest:text});
    const errors:Partial<Record<keyof Requirements,string>>={};
    if(!result.success)for(const issue of result.error.issues){const key=issue.path[0] as keyof Requirements;errors[key]=userError(new Error(issue.message),"请检查填写内容");}
    if(!form.destination.trim())errors.destination="请填写目的地";
    if(!form.startDate)errors.startDate="请选择出发日期";
    if(!Number.isInteger(form.days)||form.days<1||form.days>30)errors.days="请填写正确的旅行天数";
    if(!Number.isInteger(form.travelers)||form.travelers<1||form.travelers>50)errors.travelers="请填写正确的出行人数";
    if(form.budgetCny!==null&&(!Number.isFinite(form.budgetCny)||form.budgetCny<=0||form.budgetCny>10000000))errors.budgetCny="请填写有效预算（大于 0，最多 1000 万）";
    setFieldErrors(errors);
    if(Object.keys(errors).length){setConfirmed(null);if(errors.destination)destinationInput.current?.focus();else if(errors.startDate)dateInput.current?.focus();return;}
    if(!authenticated){onRequireAuth();return;}
    if(result.success)setConfirmed(result.data);
  }
  return <section className={page?"requirements-page":"home-planner"} aria-busy={!!busy}>{!page&&<><div className="home-heading"><h1>Elsewhere</h1><p className="home-tagline">生活之外，还有世界</p><p className="home-tagline-en" lang="en">There's a world beyond the everyday.</p></div><div className="home-input"><fieldset disabled={!!busy}><label className="sr-only" htmlFor="idea">旅行想法</label><textarea id="idea" maxLength={12000} rows={2} value={text} onChange={e=>{setText(e.target.value);setConfirmed(null);}} placeholder="说说你的旅行计划…"/><button className="start-journey" aria-label="开始规划旅行" onClick={()=>{onStart();if(text.trim())void extract();}}>↗</button></fieldset></div></>}{page&&<><div className="requirements-heading"><h1>填写旅行需求</h1><div className="preferences-action-row"><button disabled={!!busy} type="button" className="apply-preferences" onClick={()=>{if(!authenticated){setError("");onRequireAuth();return;}setCustomTags(current=>Array.from(new Set([...current,...preferences.interests])));update("interests",Array.from(new Set([...form.interests,...preferences.interests])));update("specialRequirements",[form.specialRequirements,preferences.notes].filter(Boolean).join("\n"));}}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h4m4 0h8M4 17h8m4 0h4"/><circle cx="10" cy="7" r="2"/><circle cx="14" cy="17" r="2"/></svg><span>应用个人偏好</span></button></div></div><section aria-labelledby="planning-title" className="panel requirements-panel"><h2 id="planning-title" className="sr-only">旅行需求</h2><fieldset disabled={!!busy}>
      
      
      
      
      <div className="fields"><label>目的地<input ref={destinationInput} required aria-invalid={!!fieldErrors.destination} aria-describedby={fieldErrors.destination?"requirements-destination-error":undefined} value={form.destination} maxLength={120} onChange={e=>{update("destination",e.target.value);if(error==="请填写目的地")setError("");}} placeholder="城市或目的地"/>{fieldHint("destination")}</label><label>出发日期<input ref={dateInput} required type="date" aria-invalid={!!fieldErrors.startDate} aria-describedby={fieldErrors.startDate?"requirements-startDate-error":undefined} value={form.startDate||""} onChange={e=>{update("startDate",e.target.value||null);if(error==="请选择出发日期")setError("");}}/>{fieldHint("startDate")}</label><label>旅行天数<input type="number" min={1} max={30} aria-invalid={!!fieldErrors.days} aria-describedby={fieldErrors.days?"requirements-days-error":undefined} value={form.days} onChange={e=>update("days",+e.target.value)}/>{fieldHint("days")}</label><label>出行人数<input type="number" min={1} max={50} aria-invalid={!!fieldErrors.travelers} aria-describedby={fieldErrors.travelers?"requirements-travelers-error":undefined} value={form.travelers} onChange={e=>update("travelers",+e.target.value)}/>{fieldHint("travelers")}</label><label>总预算（不含机酒）<input type="number" min={1} aria-invalid={!!fieldErrors.budgetCny} aria-describedby={fieldErrors.budgetCny?"requirements-budgetCny-error":undefined} value={form.budgetCny??""} onChange={e=>update("budgetCny",e.target.value?+e.target.value:null)} placeholder="所有人的总预算"/>{fieldHint("budgetCny")}</label><div className="transport-field"><TransportPreference value={form.transportMode??"transit"} onChange={mode=>update("transportMode",mode)}/></div></div>
      <div className="interest-heading"><span>兴趣</span></div><div className="tags">{Array.from(new Set([...tags,...customTags,...form.interests])).map(tag=><button key={tag} aria-pressed={form.interests.includes(tag)} className={form.interests.includes(tag)?"selected":""} onClick={()=>update("interests",form.interests.includes(tag)?form.interests.filter(t=>t!==tag):[...form.interests,tag])}>{tag}</button>)}</div>
      
      <div className="custom-interest"><label className="sr-only" htmlFor="custom-interest">添加兴趣</label><input id="custom-interest" value={customInterest} maxLength={60} onChange={e=>{setCustomInterest(e.target.value);setInterestError("");}} onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();addInterest();}}} placeholder="输入自定义兴趣" aria-invalid={!!interestError} aria-describedby={interestError?"interest-error":undefined}/><button type="button" className="secondary" disabled={!customInterest.trim()} onClick={addInterest}>添加</button></div>{interestError&&<p id="interest-error" className="interest-error" role="alert">{interestError}</p>}
      <label className="special-label" htmlFor="special">特殊要求</label><textarea id="special" rows={3} maxLength={12000} value={form.specialRequirements} onChange={e=>update("specialRequirements",e.target.value)} placeholder="选填：可以填写想去的地方、已确定的行程安排，以及其他需求。"/>
      <div className="confirm-row"><button type="button" onClick={confirm}>确认需求</button></div></fieldset>
      {confirmed&&<div className="confirmation"><h3>已确认</h3><p>{confirmed.destination} · {confirmed.days}天 · {confirmed.travelers}人 · {confirmed.startDate||"日期待定"}</p><p>出行方式：{confirmed.transportMode==="driving"?"打车":"公共交通（公交 / 地铁）"}</p><p>兴趣：{confirmed.interests.length?confirmed.interests.join("、"):"未选择"}</p><p>总预算：{confirmed.budgetCny===null?"未指定":`¥${confirmed.budgetCny}`}</p><details><summary>查看完整需求</summary><p className="preserved">{confirmed.originalRequest}</p><p className="preserved">{confirmed.specialRequirements}</p></details><button type="button" disabled={!!busy} onClick={()=>void generate()}>{generating.current?"正在生成…":"生成行程"}</button></div>}
      {busy&&<p className="notice" role="status">{busy}</p>}{error&&<p id="requirements-error" className="error" role="alert">{error}</p>}
    </section></>}</section>;
}
