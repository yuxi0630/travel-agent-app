"use client";
import {userError} from "@/shared/user-error";
import { useEffect,useRef,useState } from "react";
import type { PublicUser,Preferences,SavedPlan } from "@/shared/app";
import {PasswordSettings} from "./password-settings";
import {TripCard} from "./trip-card";
import { RequirementsForm } from "./requirements-form";
import { PlanWorkspace } from "./plan-workspace";
import { api } from "./api";
import { AuthPasswordInput } from "./auth-password-input";
type Session = {user:PublicUser|null;storageMode:string;providers:Record<string,boolean>};
type HistoryItem = import("@/shared/plan-summary").PlanSummary;
export function TravelApp({initialTab="planner",initialPlanId}:{initialTab?:string;initialPlanId?:string}){
  const [session,setSession]=useState<Session|null>(null);const [tab,setTab]=useState(initialTab);const [plan,setPlan]=useState<SavedPlan|null>(null);const [history,setHistory]=useState<HistoryItem[]>([]);
  const [preferences,setPreferences]=useState<Preferences>({interests:[],notes:""}); const [auth,setAuth]=useState(false);const [authTarget,setAuthTarget]=useState<string|null>(null);const [register,setRegister]=useState(false);const [error,setError]=useState("");const [busy,setBusy]=useState(false);const [notice,setNotice]=useState("");
  useEffect(()=>{if(!notice)return;const timer=window.setTimeout(()=>setNotice(""),3000);return()=>window.clearTimeout(timer);},[notice]);
  async function refresh(){const s=await api<Session>("session");setSession(s);if(s.user)setPreferences(await api<Preferences>("preferences"));}
  useEffect(()=>{refresh().catch(e=>setError(userError(e)));},[]);
  const locationVersion=useRef(0);
  useEffect(()=>{
    let disposed=false;
    async function restore(){
      const version=++locationVersion.current;
      const path=window.location.pathname;
      const planId=/^\/plans\/([^/]+)\/?$/.exec(path)?.[1];
      setNotice("");setError("");
      if(planId){
        setTab("plan");setPlan(null);setBusy(true);
        try{const saved=await api<SavedPlan>(`plans/${encodeURIComponent(planId)}`);if(!disposed&&version===locationVersion.current)setPlan(saved);}
        catch(e){if(!disposed&&version===locationVersion.current)setError(userError(e));}
        finally{if(!disposed&&version===locationVersion.current)setBusy(false);}
      }else{
        const view=new URLSearchParams(window.location.search).get("view");
        const next=path==="/requirements"?"requirements":view==="history"||view==="preferences"?view:"planner";
        setTab(next);
        if(next==="history"){
          setBusy(true);
          try{const items=await api<HistoryItem[]>("plans");if(!disposed&&version===locationVersion.current)setHistory(items);}
          catch(e){if(!disposed&&version===locationVersion.current)setError(userError(e));}
          finally{if(!disposed&&version===locationVersion.current)setBusy(false);}
        }
      }
    }
    void restore();window.addEventListener("popstate",restore);
    return()=>{disposed=true;window.removeEventListener("popstate",restore);};
  },[initialPlanId]);
  async function run(action:()=>Promise<void>){setBusy(true);setError("");setNotice("");try{await action();}catch(e){setError(userError(e,"请求失败"));}finally{setBusy(false);}}
  function showPlan(p:SavedPlan){locationVersion.current++;setPlan(p);setTab("plan");setNotice("");setError("");const url=`/plans/${encodeURIComponent(p.id)}`;if(window.location.pathname!==url)window.history.pushState(null,"",url);window.scrollTo({top:0,behavior:"smooth"});}
  function requestLogin(target:string|null=null){setAuthTarget(target);setRegister(false);setError("");setAuth(true);}
  function navigate(next:string){if((next==="preferences"||next==="history")&&!session?.user){requestLogin(next);return;}enterPage(next);}
  function enterPage(next:string){locationVersion.current++;setBusy(false);setNotice("");const url=next==="requirements"?"/requirements":next==="history"||next==="preferences"?`/?view=${next}`:"/";if(window.location.pathname+window.location.search!==url)window.history.pushState(null,"",url);setTab(next);setError("");window.scrollTo({top:0});if(next==="history")void run(async()=>setHistory(await api<HistoryItem[]>("plans")));}
  return <div className={`shell ${tab==="planner"?"home-shell":tab==="plan"&&plan?"plan-shell":""}`}><header className="site-header"><div className="header-inner"><a className="brand" href="/">elsewhere</a><nav aria-label="主导航">{[["planner","首页"],["requirements","创建行程"],["history","我的旅行"],["preferences","个人中心"]].map(([key,label])=><button key={key} aria-current={tab===key?"page":undefined} className={tab===key?"active":""} onClick={()=>navigate(key)}>{label}</button>)}</nav><div className="toolbar">{session?.user?<><button className="secondary account-avatar" aria-label={`${session.user.name}，个人中心`} title={session.user.name} onClick={()=>navigate("preferences")}>{Array.from(session.user.name.trim())[0]?.toLocaleUpperCase()||"旅"}</button><button className="secondary logout-button" disabled={busy} onClick={()=>run(async()=>{await api("logout","POST",{});setPlan(null);setHistory([]);setPreferences({interests:[],notes:""});navigate("planner");await refresh();})}>退出登录</button></>:<button className="auth-nav-button" onClick={()=>setAuth(true)}>登录 / 注册 ↗</button>}</div></div></header><main>
  {error&&!auth&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status" className="notice">{notice}</p>}{busy&&!auth&&<p role="status" className="notice">正在处理…</p>}
  {(tab==="planner"||tab==="requirements")&&<RequirementsForm draftStorageKey={`travel-agent:requirements-draft:${session?.user?.id||"anonymous"}`} authenticated={!!session?.user} onRequireAuth={()=>requestLogin()} preferences={preferences} onPlan={showPlan} page={tab==="requirements"} onStart={()=>navigate("requirements")}/>}
  {tab==="plan"&&!plan&&!busy&&<section className="intro empty-page"><h1>暂无行程</h1><div className="toolbar"><button onClick={()=>navigate("planner")}>开始规划 ↗</button><button className="secondary" onClick={()=>navigate("history")}>我的旅行</button></div></section>}{tab==="plan"&&plan&&<PlanWorkspace key={plan.id} initial={plan} onUpdate={setPlan}/>}
  {tab==="history"&&<section className="intro"><h1>我的旅行</h1><div className="history-grid">{history.map(item=><TripCard key={item.id} item={item} busy={busy} onOpen={()=>run(async()=>showPlan(await api<SavedPlan>(`plans/${item.id}`)))} onDelete={()=>{if(window.confirm("永久删除这个旅行计划？"))void run(async()=>{await api(`plans/${item.id}`,"DELETE",{});setHistory(await api<HistoryItem[]>("plans"));if(plan?.id===item.id)setPlan(null);});}}/>)}</div>{!history.length&&<div className="panel"><p>{session?.user?"暂无旅行计划":"登录后查看旅行"}</p><button onClick={()=>session?.user?navigate("planner"):setAuth(true)}>{session?.user?"开始规划":"登录"}</button></div>}</section>}
  {tab==="preferences"&&<section className="intro profile-page"><h1>个人中心</h1>{session?.user?<div className="profile-grid"><div className="profile-column"><section className="panel profile-card"><div className="profile-header"><div className="profile-avatar" aria-hidden="true">{Array.from(session.user.name.trim())[0]?.toLocaleUpperCase()||"旅"}</div></div><form className="profile-details-form" onSubmit={e=>{e.preventDefault();const fields=new FormData(e.currentTarget);void run(async()=>{await api("profile","PUT",{name:fields.get("name")});await refresh();setNotice("个人信息已保存。");});}}><label>用户名<input name="name" defaultValue={session.user.name} required maxLength={60}/></label><label>邮箱<input value={session.user.email} readOnly/></label><button disabled={busy}>保存个人信息</button></form></section><section className="panel security-card"><PasswordSettings onSaved={()=>setNotice("密码已修改。")}/></section></div><div className="panel"><h2>旅行偏好</h2><label>兴趣（逗号分隔）<input value={preferences.interests.join("，")} onChange={e=>setPreferences(p=>({...p,interests:e.target.value.split(/[,，]/).filter(Boolean)}))}/></label><label>特殊要求<textarea rows={6} maxLength={12000} value={preferences.notes} onChange={e=>setPreferences(p=>({...p,notes:e.target.value}))}/></label><button className="save-preferences" disabled={busy} onClick={()=>run(async()=>{await api("preferences","PUT",{interests:preferences.interests,notes:preferences.notes});setNotice("个人偏好已保存。");})}>保存个人偏好</button></div></div>:<p className="login-required" role="status">请先登录</p>}</section>}
  </main>
  {auth&&<div className="modal-backdrop"><section role="dialog" aria-modal="true" aria-labelledby="auth-title" className="panel modal"><button className="close secondary" aria-label="关闭登录" onClick={()=>{setAuth(false);setAuthTarget(null);setError("");}}>×</button><h2 id="auth-title">{register?"注册":"登录"}</h2><form onInvalid={e=>{e.preventDefault();const field=e.target;if(field instanceof HTMLInputElement){const label=field.name==="name"?"用户名":field.name==="email"?"邮箱":"密码";setError(field.validity.valueMissing?`请填写${label}。`:field.name==="email"?"请输入有效的邮箱地址。":field.name==="password"?(field.validity.tooShort?"密码至少 6 位。":"密码只能包含字母、数字和下划线。"):`请检查${label}。`);}}} onSubmit={e=>{e.preventDefault();const fields=new FormData(e.currentTarget);void run(async()=>{await api(register?"register":"login","POST",{email:fields.get("email"),password:fields.get("password"),...(register?{name:fields.get("name")}: {})});await refresh();setAuth(false);if(authTarget){enterPage(authTarget);setAuthTarget(null);}});}}>{register&&<label>用户名<input required name="name" maxLength={60} autoComplete="nickname"/></label>}<label>邮箱<input required type="email" name="email" maxLength={200} autoComplete="email"/></label><label>密码<AuthPasswordInput key={register?"register":"login"} required name="password" minLength={6} maxLength={72} pattern={register?"[A-Za-z0-9_]+":undefined} title={register?"至少 6 位，仅限字母、数字和下划线":undefined} autoComplete={register?"new-password":"current-password"}/></label>{register&&<small>至少6位字符（字母、数字或下划线）</small>}<div className="toolbar"><button disabled={busy}>{register?"注册并登录":"登录"}</button><button type="button" className="secondary" onClick={()=>{setRegister(!register);setError("");}}>{register?"已有账户，去登录":"注册新账户"}</button></div></form>{error&&<p role="alert" className="error">{error}</p>}</section></div>}
  </div>;
}
