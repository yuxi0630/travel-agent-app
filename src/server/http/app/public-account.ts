import { registrationPasswordSchema } from "@/shared/auth";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { currentUser, createSession, logout, userKey, publicUser, type User } from "@/server/auth/session";
import { getRecord, putRecord, storageMode } from "@/server/storage/store";
import { RequestError } from "@/server/http/request";
import { limit } from "@/server/http/limit";
import type { AppContext } from "./context";
const authSchema = z.object({ email: z.string().email().max(200).transform(v => v.toLowerCase()), password: z.string().min(6, "密码至少 6 位").max(72).refine(v => Buffer.byteLength(v) <= 72, "密码 UTF-8 长度不得超过72字节"), name: z.string().trim().min(1).max(60).optional() });
export async function handlePublicAccount(context: AppContext): Promise<Response | undefined> {
    const { action, method, body, respond } = context;
    if (action === "session" && method === "GET") {
        const user = await currentUser();
        return respond({ user: user ? publicUser(user) : null, storageMode: storageMode(), providers: { deepseek: !!process.env.DEEPSEEK_API_KEY, search: !!process.env.TAVILY_API_KEY, amap: !!process.env.AMAP_API_KEY, images: !!process.env.UNSPLASH_ACCESS_KEY || !!process.env.AMAP_API_KEY } });
    }
    if (["login", "register"].includes(action) && method === "POST") {
        limit(`auth-global`, 40); // bounded single-process protection; reverse-proxy limits required for scale
        const input = authSchema.parse(body);
        limit(`auth:${input.email}`, 10, 15 * 60000);
        let user: User;
        if (action === "register") {
            const password = registrationPasswordSchema.safeParse(input.password);
            if (!password.success)
                throw new RequestError("INVALID_INPUT", password.error.issues[0].message, 400);
            user = { id: crypto.randomUUID(), email: input.email, name: input.name || input.email.split("@")[0], passwordHash: await bcrypt.hash(input.password, 12) };
            if (!await putRecord(userKey(input.email), "user", user.id, user, 0))
                throw new RequestError("ACCOUNT_EXISTS", "该邮箱暂不可注册，请尝试登录。", 409);
        }
        else {
            const found = await getRecord<User>(userKey(input.email));
            // Compare against a valid dummy hash too, to avoid trivial account timing disclosure.
            const valid = await bcrypt.compare(input.password, found?.data.passwordHash || "$2b$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW");
            if (!found || !valid)
                throw new RequestError("INVALID_LOGIN", "邮箱或密码错误。", 401);
            user = found.data;
        }
        await createSession(user);
        return respond(publicUser(user));
    }
    if (action === "logout" && method === "POST") {
        await logout();
        return respond(null);
    }
}
