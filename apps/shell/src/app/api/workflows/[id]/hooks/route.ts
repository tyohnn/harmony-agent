import { kernelForRow, receiveWorkflowHook } from "@os-playground/kernel";

/**
 * 워크플로로 들어오는 웹훅(2026-11-27). 코드에 `webhook()` 을 둔 워크플로만 받는다. Standard Webhooks 서명(`webhook-id` · `webhook-timestamp` ·
 * `webhook-signature`)을 그 워크플로의 비밀로 확인하고, 맞으면 본문을 입력의 `body` 로 실행을 연다(`receiveWorkflowHook`).
 *
 * | 답 | 뜻 |
 * |---|---|
 * | 202 | 실행을 열었다. 실행 번호를 준다 |
 * | 200 | 같은 `webhook-id` 를 이미 받았다. 보낸 쪽이 다시 보내지 않게 성공으로 답한다 |
 * | 401 | 서명이 틀렸거나 오래되었거나, 비밀이 없거나, `webhook()` 이 없거나, 없는 워크플로다. 어느 것인지 밝히지 않는다 |
 * | 409 | 꺼 둔 워크플로다 |
 * | 413 | 본문이 1MB 를 넘는다 |
 * | 429 | 그 워크플로의 실행이 너무 많이 돌고 있다 |
 *
 * ⚠ 서명은 받은 바이트 그대로 잰다. JSON 으로 읽었다가 다시 쓰면 서명이 맞지 않는다.
 * ⚠ 사람의 쿠키 없이 들어오는 길이라 조직은 DB 의 줄이 정한다(`kernelForRow`). 없는 워크플로는 틀린 서명과 같은 401 이다.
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
    const kernel = await kernelForRow({ kind: "workflow", id }, "hook");
    const result = kernel === undefined
        ? { kind: "rejected" as const }
        : await receiveWorkflowHook(id, {
            headers: { id: request.headers.get("webhook-id"), timestamp: request.headers.get("webhook-timestamp"), signature: request.headers.get("webhook-signature") },
            body,
        }, kernel);

    switch (result.kind)
    {
        case "rejected":
            return Response.json({ error: "서명을 확인하지 못했어요. 주소와 웹훅 비밀을 확인한 뒤 다시 서명해 주세요." }, { status: 401 });
        case "disabled":
            return Response.json({ error: "꺼 둔 워크플로예요. 켠 뒤 다시 보내 주세요." }, { status: 409 });
        case "busy":
            return Response.json({ error: "이 워크플로의 실행이 많이 밀려 있어요. 잠시 뒤 다시 보내 주세요." }, { status: 429, headers: { "retry-after": "60" } });
        case "duplicate":
            return Response.json({ duplicate: true });
        case "ran":
            return Response.json({ runId: result.run.id }, { status: 202 });
    }
}
