import { LOCAL_TENANT, systemKernel, type AppApiResult, type AppCaller, type KernelConfig } from "@os-playground/kernel";

/**
 * 앱 API(9단계)의 창구들이 함께 쓰는 것. 머리 `Authorization: Bearer <토큰>` 에서 7단계의 열쇠를 읽고, 커널의 답을 HTTP 로 옮긴다.
 *
 * ⚠ **판정은 커널이 한다**(`packages/kernel/src/app-api.ts`). 창구는 열쇠와 주소의 앱 · 세션을 넘기고 답을 그대로 옮긴다.
 * ⚠ 거절(403)에는 어느 권한이 없는지(`permission`)를 함께 싣는다. 앱이 그 이름으로 사람에게 무엇을 허용해 달라고 할지 고른다.
 */
export type SessionParams = { params: Promise<{ id: string; sessionId: string }> };

export const callerOf = async (request: Request, { params }: SessionParams): Promise<AppCaller> =>
{
    const { id, sessionId } = await params;

    return { appId: id, sessionId, token: /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "" };
};

/**
 * 앱의 열쇠로 들어온 부름을 커널에 넘길 설정. 사람의 쿠키 없이 들어오는 길이라 시스템으로 부른다.
 *
 * ⚠ 지금은 로컬 조직이다. 조직이 여럿이 되면 서명한 열쇠가 조직을 정한다.
 */
export const appKernel = (_caller: AppCaller): KernelConfig => systemKernel(LOCAL_TENANT.id, "app-key");

export const answer = (result: AppApiResult): Response =>
    result.ok
        ? Response.json(result.value, { status: result.status })
        : Response.json({ error: result.error, ...(result.permission === undefined ? {} : { permission: result.permission }) }, { status: result.status });

/** 본문을 JSON 으로 읽는다. 읽지 못하면 `null` 이고, 커널이 모양을 보고 400 으로 답한다 */
export const bodyOf = async (request: Request): Promise<unknown> => request.json().catch(() => null);
