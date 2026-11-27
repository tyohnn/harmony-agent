import type { HookHeaders } from "@os-playground/kernel";

/**
 * 서명해 보내는 창구(웹훅 · 앱 이벤트 · 신호)가 함께 쓰는 본문 읽기(2026-11-27). 받은 바이트 그대로의 글과 Standard Webhooks 머리말을 돌려준다.
 *
 * ⚠ 서명은 받은 바이트 그대로 잰다. JSON 으로 읽었다가 다시 쓰면 서명이 맞지 않으므로 글로만 읽는다.
 * ⚠ 크기는 `content-length` 로 먼저 보고, 머리말이 없거나 틀렸을 수 있어 읽은 뒤에 다시 본다. 넘으면 413 의 답을 돌려준다.
 */
export interface SignedBody
{
    readonly headers: HookHeaders;
    readonly body: string;
}

/** 한도의 글. 1MB 처럼 KB · MB 로 적는다 */
const limitText = (maxBytes: number): string => (maxBytes >= 1024 * 1024 ? `${maxBytes / (1024 * 1024)}MB` : `${maxBytes / 1024}KB`);

export const readSignedBody = async (request: Request, maxBytes: number): Promise<SignedBody | Response> =>
{
    // ux-writing: 서명해 보내는 프로그램의 개발자가 읽는 오류
    const tooLarge = (): Response => Response.json({ error: `본문이 너무 커요. ${limitText(maxBytes)}까지 보낼 수 있어요.` }, { status: 413 });

    if (Number(request.headers.get("content-length") ?? "0") > maxBytes)
    {
        return tooLarge();
    }

    const body = await request.text();

    if (Buffer.byteLength(body, "utf8") > maxBytes)
    {
        return tooLarge();
    }

    return {
        headers: { id: request.headers.get("webhook-id"), timestamp: request.headers.get("webhook-timestamp"), signature: request.headers.get("webhook-signature") },
        body,
    };
};
