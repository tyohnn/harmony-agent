import { kernelForRow, receiveWorkflowAppEvent } from "@os-playground/kernel";

/**
 * 워크플로의 앱 이벤트 구독의 콜백(2026-11-27). 코드의 `appEvent()` 마다 앱에 신청한 구독으로 앱이 서명해 보낸 확인 요청과 이벤트를 받는다(`receiveWorkflowAppEvent`).
 * 서명의 비밀은 구독을 신청할 때 우리가 앱에 넘긴 것이다. 이벤트는 앱이 보낸 `data` 를 입력으로 그 워크플로의 실행을 연다.
 *
 * | 답 | 뜻 |
 * |---|---|
 * | 200 | 확인 요청이면 `{ challenge }` 를 그대로 돌려준다. 같은 `webhook-id` 를 이미 받았으면 `{ duplicate: true }` 다 |
 * | 202 | 실행을 열었다. 구독 중이 아닌 이름 · 지금 버전에 없는 `appEvent()` · 제어 알림(`gap` · `terminated`)은 받기만 한다 |
 * | 401 | 서명이 틀렸거나 오래되었거나, 없는 구독이거나 다른 워크플로의 구독이다. 어느 것인지 밝히지 않는다 |
 * | 409 | 꺼 둔 워크플로다 |
 * | 410 | 앱을 삭제했거나 실행을 여는 권한(`agent.wake`)을 거두었다. 앱이 더 보내지 않게 한다 |
 * | 413 | 본문이 256KiB 를 넘는다(MCP Events 의 한도) |
 * | 422 | 서명은 맞지만 본문을 읽지 못했다 |
 * | 429 | 그 워크플로의 실행이 너무 많이 돌고 있다 |
 *
 * ⚠ 서명은 받은 바이트 그대로 잰다. JSON 으로 읽었다가 다시 쓰면 서명이 맞지 않는다.
 * ⚠ 사람의 쿠키 없이 들어오는 길이라 조직은 DB 의 줄이 정한다(`kernelForRow`). 없는 워크플로는 틀린 서명과 같은 401 이다.
 */
const MAX_BYTES = 256 * 1024;

const TOO_LARGE = { error: "본문이 너무 커요. 256KiB까지 보낼 수 있어요." };

export async function POST(request: Request, { params }: { params: Promise<{ id: string; subscriptionId: string }> }): Promise<Response>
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

    const { id, subscriptionId } = await params;
    const kernel = await kernelForRow({ kind: "workflow", id }, "app-event");
    const result = kernel === undefined
        ? { kind: "rejected" as const }
        : await receiveWorkflowAppEvent(id, subscriptionId, {
            headers: { id: request.headers.get("webhook-id"), timestamp: request.headers.get("webhook-timestamp"), signature: request.headers.get("webhook-signature") },
            body,
        }, kernel);

    switch (result.kind)
    {
        case "rejected":
            return Response.json({ error: "서명을 확인하지 못했어요. 구독할 때 받은 비밀로 다시 서명해 주세요." }, { status: 401 });
        case "challenge":
            return Response.json(result.reply);
        case "malformed":
            return Response.json({ error: "본문을 읽지 못했어요. MCP Events의 형식으로 보내 주세요." }, { status: 422 });
        case "ignored":
            return Response.json({ ignored: true }, { status: 202 });
        case "gone":
            return Response.json({ error: "이 구독은 더 받지 않아요." }, { status: 410 });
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
