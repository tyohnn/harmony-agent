import { randomUUID } from "node:crypto";

import type { KernelEnv } from "../config";
import { acceptInvitation, invitationPreview, type AcceptResult } from "../organizations";
import type { SetCookie } from "./cookies";
import { authenticator, orgCookie } from "./gate";
import { hashPassword } from "./password";

/**
 * 초대 링크에서 계정을 만들고 참여하기(12c, 로컬 어댑터만). 링크를 연 사람에게 계정이 없으면 그 자리에서 초대받은 이메일로 계정을 세우고,
 * 들어간 세션 쿠키와 그 조직의 쿠키를 함께 돌려준다.
 *
 * ⚠ 이메일은 사람이 선택하지 않는다. 초대받은 이메일 그대로 계정을 세우므로 링크로 다른 이메일의 계정을 만들지 못한다.
 * ⚠ 그 이메일의 계정이 이미 있으면 만들지 않는다(`exists`). 남의 계정에 비밀번호를 덧씌우지 못하게, 로그인해서 받게 한다.
 * ⚠ Supabase 어댑터는 서버가 계정을 만들지 않는다(브라우저의 Supabase 클라이언트가 가입한다). 그래서 `unsupported` 다.
 */
export const PASSWORD_MIN = 8;

export const ACCOUNT_NAME_LIMIT = 40;

export type InviteSignUp =
    | { readonly kind: "joined"; readonly tenantId: string; readonly cookies: ReadonlyArray<SetCookie> }
    | { readonly kind: "unsupported" }
    | { readonly kind: "exists" }
    | { readonly kind: "invalid"; readonly error: string }
    | Extract<AcceptResult, { kind: "refused" }>;

export const signUpForInvitation = async (
    token: string,
    request: { readonly name: string; readonly password: string },
    kernel: KernelEnv,
    now: Date,
    env: NodeJS.ProcessEnv = process.env,
): Promise<InviteSignUp> =>
{
    const auth = authenticator(kernel, env);

    if (auth.kind !== "local")
    {
        return { kind: "unsupported" };
    }

    const name = request.name.trim();

    if (name === "" || Array.from(name).length > ACCOUNT_NAME_LIMIT)
    {
        return { kind: "invalid", error: `이름은 1자에서 ${ACCOUNT_NAME_LIMIT}자까지 적어 주세요.` };
    }

    if (request.password.length < PASSWORD_MIN)
    {
        return { kind: "invalid", error: `비밀번호는 ${PASSWORD_MIN}자 이상으로 정해 주세요.` };
    }

    const preview = await invitationPreview(kernel, token, now);

    if (preview === undefined)
    {
        return { kind: "refused", verdict: "not-found" };
    }

    if (preview.status !== "pending")
    {
        return { kind: "refused", verdict: preview.status === "accepted" ? "used" : preview.status };
    }

    if (await kernel.store.findLocalAccount(preview.email) !== undefined)
    {
        return { kind: "exists" };
    }

    const userId = randomUUID();
    const account = await kernel.store.ensureLocalAccount({ userId, email: preview.email, name, passwordHash: await hashPassword(request.password), createdAt: now.toISOString() });

    // ⚠ 그사이 같은 이메일의 계정이 섰으면 DB 가 처음 것을 돌려준다. 그 계정으로 들이지 않는다
    if (account.userId !== userId)
    {
        return { kind: "exists" };
    }

    const accepted = await acceptInvitation(kernel, { userId, name, email: account.email }, token, now);

    return accepted.kind === "refused" ? accepted : { kind: "joined", tenantId: accepted.tenantId, cookies: [auth.issue(userId, now), orgCookie(accepted.tenantId, env)] };
};
