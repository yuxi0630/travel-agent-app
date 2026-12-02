import { TravelApp } from "@/components/travel-app";
export default async function PlanPage({params}:{params:Promise<{id:string}>}) {
 const {id}=await params;
 return <TravelApp initialTab="plan" initialPlanId={id}/>;
}
