"use client";
import {useState} from "react";
import {registrationPasswordSchema} from "@/shared/auth";
import {userError} from "@/shared/user-error";
import {api} from "./api";
export function PasswordSettings({onSaved}:{onSaved:()=>void}){
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  return <details className="password-settings"><summary><span className="password-summary-label"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg>修改密码</span><svg className="password-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></summary><form onSubmit={async event=>{
    event.preventDefault();if(busy)return;const form=event.currentTarget,fields=new FormData(form);
    const currentPassword=String(fields.get("currentPassword")||""),newPassword=String(fields.get("newPassword")||""),confirmPassword=String(fields.get("confirmPassword")||"");
    const parsed=registrationPasswordSchema.safeParse(newPassword);setError("");
    if(!parsed.success){setError(userError(parsed.error));return;}
    if(newPassword!==confirmPassword){setError("两次输入的新密码不一致。");return;}
    setBusy(true);try{await api("profile/password","PUT",{currentPassword,newPassword,confirmPassword});form.reset();onSaved();}catch(e){setError(userError(e));}finally{setBusy(false);}
  }}><fieldset disabled={busy}><label>当前密码<input required type="password" name="currentPassword" maxLength={72} autoComplete="current-password"/></label><label>新密码<input required type="password" name="newPassword" minLength={6} maxLength={72} pattern="[A-Za-z0-9_]+" autoComplete="new-password"/></label><small>至少6位字符（字母、数字或下划线）</small><label>确认新密码<input required type="password" name="confirmPassword" minLength={6} maxLength={72} pattern="[A-Za-z0-9_]+" autoComplete="new-password"/></label><button disabled={busy}>{busy?"正在保存…":"保存密码"}</button></fieldset>{error&&<p className="error" role="alert">{error}</p>}</form></details>;
}
