import type { VaultOutcome } from "@os-playground/kernel";

/**
 * 금고 창구가 함께 쓰는 답 만들기. 커널의 결과(`VaultOutcome`)를 JSON 답으로 옮긴다.
 *
 * ⚠ 답에는 값(토큰 · 환경 변수의 값)도 봉인한 글도 싣지 않는다. 커널이 값이 없는 모양만 돌려주고, 이 파일은 받은 것을 그대로 옮긴다.
 */
export const respond = <T>(outcome: VaultOutcome<T>, status = 200): Response =>
    outcome.ok ? Response.json(outcome.value, { status }) : Response.json({ error: outcome.reason }, { status: outcome.status });

/** 본문에서 이름을 읽는다. 문자열이 아니면 `undefined` 다 */
export const nameOf = async (request: Request): Promise<string | undefined> =>
{
    const body: unknown = await request.json().catch(() => null);

    if (typeof body !== "object" || body === null || !("name" in body))
    {
        return undefined;
    }

    return typeof body.name === "string" ? body.name : undefined;
};
