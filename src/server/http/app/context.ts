import type { User } from "@/server/auth/session";
export type AppContext = {
    request: Request;
    requestId: string;
    path: string[];
    action: string;
    method: string;
    body: unknown;
    signal: AbortSignal;
    respond: (data: unknown) => Response;
};
export type AuthenticatedContext = AppContext & {
    user: User;
};
