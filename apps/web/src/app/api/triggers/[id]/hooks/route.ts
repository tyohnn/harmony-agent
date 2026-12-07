import { kernelForRow, receiveProjectHook } from "@os-playground/kernel";

/**
 * 프로젝트의 웹훅 줄로 들어오는 웹훅(2026-11-18). Standard Webhooks 서명(`webhook-id` · `webhook-timestamp` · `webhook-signature`)을 그 줄의 비밀로
 * 확인하고, 맞으면 줄의 에이전트를 줄의 말로 실행한다. 본문은 파일 하나로 붙고, 세션은 그 프로젝트의 스레드 세션으로 선다(`receiveProjectHook`).
 *
 * | 답 | 뜻 |
 * |---|---|
 * | 202 | 실행했다. 연 세션과 스레드의 번호를 준다 |
 * | 200 | 같은 `webhook-id` 를 이미 받았다. 보낸 쪽이 다시 보내지 않게 성공으로 답한다 |
 * | 401 | 서명이 틀렸거나 오래되었거나, 비밀이 없거나, 없는 줄이다. 어느 것인지 밝히지 않는다 |
 * | 409 | 꺼 둔 줄이거나 그 에이전트를 보관했다 |
 * | 413 | 본문이 1MB 를 넘는다 |
 * | 500 | 실행 한 줄은 잡았지만 스레드를 열지 못했다 |
 *
 * ⚠ 서명은 받은 바이트 그대로 잰다. JSON 으로 읽었다가 다시 쓰면 서명이 맞지 않는다.
 * ⚠ 사람의 쿠키 없이 들어오는 길이라 조직은 DB 의 줄이 정한다(`kernelForRow`). 없는 줄은 틀린 서명과 같은 401 이다.
 */
const MAX_BYTES = 1024 * 1024;

const TOO_LARGE = { error: "본문이 너무 커요. 1MB까지 보낼 수 있어요." };

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    if (Number(request.headers.get("content-length") ?? "0") > MAX_BYTES)
    {
        return Response.json(TOO_LARGE, { status: 413 });
    }

    const body = await request.text();

    if (Buffer.byteLength(body, "utf8") > MAX_BYTES)
    {
        return Response.json(TOO_LARGE, { status: 413 });
    }

    const { id } = await params;
    const kernel = await kernelForRow({ kind: "project_trigger", id }, "hook");
    const result = kernel === undefined
        ? { kind: "rejected" as const }
        : await receiveProjectHook(id, {
            headers: { id: request.headers.get("webhook-id"), timestamp: request.headers.get("webhook-timestamp"), signature: request.headers.get("webhook-signature") },
            body,
        }, kernel);

    switch (result.kind)
    {
        case "rejected":
            return Response.json({ error: "서명을 확인하지 못했어요. 프로젝트 설정의 웹훅 비밀로 다시 서명해 주세요." }, { status: 401 });
        case "disabled":
            return Response.json({ error: "꺼 둔 웹훅이에요. 프로젝트 설정에서 켠 뒤 보내 주세요." }, { status: 409 });
        case "inactive":
            return Response.json({ error: "이 웹훅의 에이전트를 보관했어요." }, { status: 409 });
        case "duplicate":
            return Response.json({ duplicate: true });
        case "failed":
            return Response.json({ error: "세션을 열지 못했어요. 잠시 뒤 다시 보내 주세요." }, { status: 500 });
        case "ran":
            return Response.json({ sessionId: result.sessionId, threadId: result.threadId }, { status: 202 });
    }
}
