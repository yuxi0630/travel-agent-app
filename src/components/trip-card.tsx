"use client";
import {useState} from "react";
import type {PlanSummary} from "@/shared/plan-summary";
const statusLabel={undated:"日期待定",upcoming:"待出发",ongoing:"旅行中",completed:"已结束"};
export function TripCard({item,busy,onOpen,onDelete}:{item:PlanSummary;busy:boolean;onOpen:()=>void;onDelete:()=>void}){
  const [failed,setFailed]=useState(false);
  return <article className="panel trip-card"><div className="trip-cover">{item.cover&&!failed?<img src={item.cover.url} alt={item.destination} loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:<div className="trip-cover-empty"><span>{item.destination}</span><small>暂无图片</small></div>}<span className={`trip-status ${item.status}`}>{statusLabel[item.status]}</span></div><div className="trip-body"><h2>{item.destination}</h2><p className="trip-date">{item.startDate&&item.endDate?<><time dateTime={item.startDate}>{item.startDate.replaceAll("-",".")}</time> — <time dateTime={item.endDate}>{item.endDate.replaceAll("-",".")}</time><span> · {item.days} 天</span></>:`${item.days} 天 · 日期待定`}</p><div className="toolbar"><button disabled={busy} onClick={onOpen}>打开行程</button><button className="secondary" disabled={busy} onClick={onDelete}>删除</button></div></div></article>;
}
