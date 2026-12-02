import { registrationPasswordSchema } from "@/shared/auth";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { createSession, logout, userKey, publicUser, type User } from "@/server/auth/session";
import { getRecord, putRecord } from "@/server/storage/store";
import { RequestError } from "@/server/http/request";
import { limit } from "@/server/http/limit";
import { preferencesSchema, type Preferences } from "@/shared/app";
import type { AuthenticatedContext } from "./context";
export async function handleAccount(context: AuthenticatedContext): Promise<Response | undefined> {
    const { action, method, body, respond, user } = context;
    if (action === "map-config" && method === "GET") {
        if (!process.env.AMAP_JS_API_KEY || !process.env.AMAP_JS_SECURITY_CODE)
            throw new RequestError("NOT_CONFIGURED", "交互地图尚未配置高德 JS API 授权。", 503);
        return respond({ key: process.env.AMAP_JS_API_KEY });
    }
    if (action === "profile/password" && method === "PUT") {
        limit(`password-change:${user.id}`, 5, 15 * 60000);
        const parsed = z.object({ currentPassword: z.string().min(1, "请输入当前密码").max(72), newPassword: registrationPasswordSchema, confirmPassword: z.string() }).strict().safeParse(body);
        if (!parsed.success)
            throw new RequestError("INVALID_INPUT", parsed.error.issues[0].message, 400);
        const input = parsed.data;
        if (input.newPassword !== input.confirmPassword)
            throw new RequestError("PASSWORD_MISMATCH", "两次输入的新密码不一致。", 400);
        const key = userKey(user.email), record = await getRecord<User>(key);
        if (!record || !await bcrypt.compare(input.currentPassword, record.data.passwordHash))
            throw new RequestError("INVALID_PASSWORD", "当前密码错误。", 400);
        if (input.newPassword === input.currentPassword)
            throw new RequestError("SAME_PASSWORD", "新密码不能与当前密码相同。", 400);
        const next: User = { ...record.data, passwordHash: await bcrypt.hash(input.newPassword, 12), credentialVersion: (record.data.credentialVersion ?? 0) + 1 };
        if (!await putRecord(key, "user", user.id, next, record.revision))
            throw new RequestError("VERSION_CONFLICT", "账户信息已更新，请重试。", 409);
        await logout();
        await createSession(next);
        return respond(null);
    }
    if (action === "profile" && method === "PUT") {
        const input = z.object({ name: z.string().trim().min(1).max(60) }).strict().parse(body);
        const key = userKey(user.email);
        const record = await getRecord<User>(key);
        if (!record || !await putRecord(key, "user", user.id, { ...record.data, name: input.name }, record.revision))
            throw new RequestError("VERSION_CONFLICT", "个人信息已更新，请重试。", 409);
        return respond(publicUser({ ...record.data, name: input.name }));
    }
    if (action === "preferences") {
        const key = `preferences:${user.id}`;
        const old = await getRecord<Preferences>(key);
        if (method === "GET")
            return respond(old?.data || { interests: [], notes: "" });
        if (method === "PUT") {
            const data = preferencesSchema.parse(body);
            if (!await putRecord(key, "preferences", user.id, data, old?.revision || 0))
                throw new RequestError("VERSION_CONFLICT", "偏好已更新，请重试。", 409);
            return respond(data);
        }
    }
}
