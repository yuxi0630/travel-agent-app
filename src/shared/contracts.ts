import { z } from "zod";
export const transportModeSchema=z.enum(["transit","driving"]);
export type TransportMode=z.infer<typeof transportModeSchema>;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "请输入有效日期");
export const requirementsSchema = z.object({
  originalRequest: z.string().max(12000).default(""),
  destination: z.string().trim().min(1, "请填写目的地").max(120),
  origin: z.string().trim().max(120),
  transportMode:transportModeSchema.optional(),
  taxiCount:z.number().int().min(1).max(50).optional(),
  startDate: date.nullable(),
  days: z.number().int().min(1).max(30),
  travelers: z.number().int().min(1).max(50),
  budgetCny: z.number().positive().max(10_000_000).nullable(),
  interests: z.array(z.string().trim().min(1).max(60)).max(20),
  // No trim, summarization or category restriction: preserve exact user text.
  specialRequirements: z.string().max(12000),
}).strict();
export const extractionInputSchema = z.object({
  text: z.string().min(1).max(12000).refine(value => value.trim().length > 0, "需求不能为空"),
  specialRequirements: z.string().max(12000),
}).strict();
export type Requirements = z.infer<typeof requirementsSchema>;
export type ApiResult<T> = { ok: true; data: T; requestId: string } | { ok: false; error: { code: string; message: string }; requestId: string };
