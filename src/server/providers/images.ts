import "server-only";
import { z } from "zod";
import type { AppStop } from "@/shared/app";
import { providerJson } from "./http";
export async function findImage(name: string, city: string, signal: AbortSignal): Promise<AppStop["image"]> {
  if (!process.env.UNSPLASH_ACCESS_KEY) return null;
  const query = new URLSearchParams({ query: `${city} ${name}`, per_page: "3" });
  const raw = await providerJson(`https://api.unsplash.com/search/photos?${query}`, { headers: { Authorization: `Client-ID ${process.env.UNSPLASH_ACCESS_KEY}` } }, signal);
  const result = z.object({ results: z.array(z.object({ description: z.string().nullable(), alt_description: z.string().nullable(), urls: z.object({ small: z.string().url() }), links: z.object({ html: z.string().url() }), user: z.object({ name: z.string(), links: z.object({ html: z.string().url() }) }) })) }).parse(raw);
  // Do not label a random city photo as a specific attraction.
  const photo = result.results.find(p => `${p.description} ${p.alt_description}`.toLowerCase().includes(name.toLowerCase()));
  if (!photo || new URL(photo.urls.small).hostname !== "images.unsplash.com" || new URL(photo.links.html).hostname !== "unsplash.com") return null;
  return { url: photo.urls.small, attribution: `${photo.user.name} / Unsplash`, sourceUrl: `${photo.links.html}?utm_source=travel_agent&utm_medium=referral` };
}
