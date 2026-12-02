import { z } from "zod";
import { requirementsSchema } from "./contracts";

export const searchArgumentsSchema = z.object({ query: z.string().trim().min(2).max(300) }).strict();
export const safeUrlSchema = z.string().url().max(2000).refine(value => {
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password;
});
export const evidenceSchema = z.object({
  id: z.string(), title: z.string().min(1).max(300), url: safeUrlSchema,
  snippet: z.string().max(1500), retrievedAt: z.string().datetime(), provider: z.literal("tavily"),
});
export type Evidence = z.infer<typeof evidenceSchema>;
export const mealBreakSchema=z.object({label:z.enum(["早餐","午餐","晚餐"]),startTime:z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),durationMinutes:z.number().int().min(15).max(180),timeLocked:z.boolean().optional()}).strict();
export const draftSchema = z.object({
  days: z.array(z.object({
    dayNumber: z.number().int().min(1).max(30),
    mealBreaks:z.array(mealBreakSchema).max(3).optional(),
    stops: z.array(z.object({
      name: z.string().trim().min(1).max(120),
      description: z.string().trim().min(1).max(600),
      startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
      durationMinutes: z.number().int().min(15).max(720),
      timeLocked:z.boolean().optional(),
      durationLocked:z.boolean().optional(),requiredVisit:z.boolean().optional(),minDurationMinutes:z.number().int().min(15).max(720).optional(),
      estimatedCostCny: z.number().min(0).max(1_000_000).nullable(),
      sourceIds: z.array(z.string().max(40)).min(1).max(5),
    }).strict()).min(1).max(6),
  }).strict()).min(1).max(30),
}).strict();
export type Draft = z.infer<typeof draftSchema>;
export type PlanningPreview = {
  id: string;
  requirements: z.infer<typeof requirementsSchema>;
  days: { dayNumber: number; date: string | null; mealBreaks?:z.infer<typeof mealBreakSchema>[]; stops: {
    id: string; name: string; description: string; startTime: string; durationMinutes: number;timeLocked?:boolean;durationLocked?:boolean;requiredVisit?:boolean;minDurationMinutes?:number;
    cost: { amountCny: number | null; kind: "estimated" | "unknown" };
    sources: Evidence[];
  }[] }[];
  warnings: { code: string; message: string }[];
  costSummary: { knownActivityCostCny: number; hasUnknownCosts: true; scope: "all_travelers_activities_only" };
  searchUsage: { rounds: number; toolCalls: number; uniqueQueries: number };
  generatedAt: string;
};
