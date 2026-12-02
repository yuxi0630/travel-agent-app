import {savedRestaurantsSchema} from "./restaurants";
import { z } from "zod";
import { requirementsSchema,transportModeSchema } from "./contracts";
import { evidenceSchema,mealBreakSchema } from "./planning";
export const stopSchema = z.object({
  id: z.string().uuid(), name: z.string().trim().min(1).max(120), description: z.string().max(1000),
  startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/), durationMinutes: z.number().int().min(15).max(720),
  timeLocked:z.boolean().optional(),
  durationLocked:z.boolean().optional(),requiredVisit:z.boolean().optional(),minDurationMinutes:z.number().int().min(15).max(720).optional(),
  cost: z.object({ amountCny: z.number().min(0).max(1000000).nullable(), kind: z.enum(["estimated", "unknown"]) }),
  sources: z.array(evidenceSchema).max(5),
  locationIssue:z.object({code:z.string().max(100),message:z.string().max(500)}).optional(),
  location: z.object({ longitude: z.number().min(-180).max(180), latitude: z.number().min(-90).max(90), amapId: z.string(), coordinateSystem: z.literal("GCJ-02"), matchedName:z.string().optional(), confirmed:z.boolean().optional() }).nullable().optional(),
  image: z.object({ url: z.string(), attribution: z.string(), sourceUrl: z.string() }).nullable().optional(),
});
export type AppStop = z.infer<typeof stopSchema>;
export type PlaceCandidate = { rating?:number; id:string; name:string; city:string; district:string; address:string; location:NonNullable<AppStop["location"]>; image:AppStop["image"] };
export const daysSchema = z.array(z.object({ restaurantRecommendations:savedRestaurantsSchema.optional(),dayNumber: z.number().int().min(1).max(30), date: z.string().nullable(),mealBreaks:z.array(mealBreakSchema).max(3).optional(), stops: z.array(stopSchema).max(12) })).min(1).max(30);
export type AppDay = z.infer<typeof daysSchema>[number];
export type RouteStep={mode:"walking"|"transit"|"driving";instruction:string;minutes:number|null};
export type Leg = { from: string; to: string; mode: "walking" | "driving" | "transit"; minutes: number | null; meters: number | null; polyline: string; fetchedAt: string | null; status: "verified" | "unavailable";steps?:RouteStep[];farePerPersonCny?:number|null;taxiFareCny?:number|null;departureTime?:string;departureDate?:string|null;requestedMode?:"transit"|"driving";unavailableReason?:string };
export type ChatMessage = { role: "user" | "assistant"; content: string; createdAt: string };
export type Proposal = { id: string; baseVersion: number; days: AppDay[]; explanation: string; expiresAt: string };
export const routePreferencesSchema=z.array(z.object({from:z.string().uuid(),to:z.string().uuid(),mode:transportModeSchema}).strict()).max(360);
export type RoutePreference=z.infer<typeof routePreferencesSchema>[number];
export type SavedPlan = { routePreferences?:RoutePreference[]; id: string; version: number; requirements: z.infer<typeof requirementsSchema>; days: AppDay[]; warnings: { code: string; message: string }[]; legs: Record<string, Leg[]>; activityCostCny: number; messages: ChatMessage[]; proposal: Proposal | null; createdAt: string; updatedAt: string };
export const preferencesSchema = z.object({ interests: z.array(z.string().min(1).max(60)).max(20), notes: z.string().max(12000),transportMode:transportModeSchema.optional() }).strict();
export type Preferences = z.infer<typeof preferencesSchema>;
export type PublicUser = { id: string; email: string; name: string };
