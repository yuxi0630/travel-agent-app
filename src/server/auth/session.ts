import "server-only";
import { cookies } from "next/headers";
import { createHash, randomBytes } from "node:crypto";
import { getRecord, putRecord, deleteRecord } from "@/server/storage/store";
import { RequestError } from "@/server/http/request";
import type { PublicUser } from "@/shared/app";
export type User = PublicUser & { passwordHash: string; credentialVersion?:number };
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const userKey = (email: string) => `user:${digest(email.toLowerCase())}`;
export const publicUser = (user: User): PublicUser => ({ id: user.id, email: user.email, name: user.name });
export async function createSession(user: User) {
  const token = randomBytes(32).toString("hex");
  await putRecord(`session:${digest(token)}`, "session", user.id, { userKey: userKey(user.email), credentialVersion:user.credentialVersion??0, expiresAt: Date.now() + 7 * 86400000 }, 0);
  (await cookies()).set("travel_session", token, { httpOnly: true, secure: process.env.COOKIE_SECURE === "true" || (process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false"), sameSite: "lax", path: "/", maxAge: 7 * 86400 });
}
export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get("travel_session")?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const session = await getRecord<{ userKey: string; expiresAt: number; credentialVersion?:number }>(`session:${digest(token)}`);
  if (!session || session.data.expiresAt < Date.now()) return null;
  const user=(await getRecord<User>(session.data.userKey))?.data;
  return user&&(user.credentialVersion??0)===(session.data.credentialVersion??0)?user:null;
}
export async function requireUser() { const user = await currentUser(); if (!user) throw new RequestError("UNAUTHORIZED", "请先登录。", 401); return user; }
export async function logout() {
  const token = (await cookies()).get("travel_session")?.value;
  if (token) { const id = `session:${digest(token)}`; const record = await getRecord(id); if (record) await deleteRecord(id, record.owner); }
  (await cookies()).delete("travel_session");
}
