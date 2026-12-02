import {z} from "zod";
export const registrationPasswordSchema=z.string().min(6,"密码至少 6 位").max(72,"密码最多 72 位").regex(/^[A-Za-z0-9_]+$/,"密码只能包含字母、数字和下划线");
