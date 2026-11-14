import { githubWebhook, kernelEnv } from "@os-playground/kernel";

/**
 * 깃허브 앱의 웹훅(2026-11-08). 깃허브 앱 설정의 Webhook URL 이 이 주소다. 사람의 쿠키 없이 들어오는 길이라 `asPerson` 으로 감싸지 않고, 서명
 * (`X-Hub-Signature-256`)과 설치 번호가 조직을 정한다. 설치를 풀거나 막은 이벤트이면 그 조직의 설치를 삭제한다.
 */
export const POST = async (request: Request): Promise<Response> =>
{
    const outcome = await githubWebhook({ event: request.headers.get("x-github-event"), signature: request.headers.get("x-hub-signature-256"), body: await request.text() }, kernelEnv().store);

    switch (outcome.kind)
    {
        case "off":
            return Response.json({ error: "깃허브 앱이 꺼져 있어요." }, { status: 404 });
        case "bad_signature":
            return Response.json({ error: "서명이 맞지 않아요." }, { status: 401 });
        default:
            return new Response(null, { status: 204 });
    }
};
