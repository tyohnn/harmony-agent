import { kernelForRow, receiveTriggerAppEvent } from "@os-playground/kernel";

/**
 * 프로젝트의 앱 이벤트 트리거의 콜백(2026-11-18). 앱이 MCP Events 로 서명해 보낸 확인 요청과 이벤트를 받는다(`receiveTriggerAppEvent`).
 * 서명의 비밀은 그 줄을 켤 때 우리가 앱에 넘긴 것이다. 이벤트는 그 줄의 에이전트를 그 줄의 말로 실행하고, 세션은 그 프로젝트의 스레드 세션으로 선다.
 *
 * | 답 | 뜻 |
 * |---|---|
 * | 200 | 확인 요청이면 `{ challenge }` 를 그대로 돌려준다. 같은 `webhook-id` 를 이미 받았으면 `{ duplicate: true }` 다 |
 * | 202 | 실행했다. 줄의 이벤트가 아닌 이름 · 구독 중이 아닌 줄 · 제어 알림(`gap` · `terminated`)은 받기만 한다 |
 * | 401 | 서명이 틀렸거나 오래되었거나, 없는 줄이거나 앱 이벤트 줄이 아니다. 어느 것인지 밝히지 않는다 |
 * | 409 | 꺼 둔 줄이거나 그 에이전트를 보관했다 |
 * | 410 | 앱을 삭제했거나 에이전트를 실행하는 권한을 거두었다. 앱이 더 보내지 않게 한다 |
 * | 413 | 본문이 256KiB 를 넘는다(MCP Events 의 한도) |
 * | 422 | 서명은 맞지만 본문을 읽지 못했다 |
 * | 500 | 실행 한 줄은 잡았지만 스레드를 열지 못했다 |
 *
 * ⚠ 서명은 받은 바이트 그대로 잰다. JSON 으로 읽었다가 다시 쓰면 서명이 맞지 않는다.
 * ⚠ 사람의 쿠키 없이 들어오는 길이라 조직은 DB 의 줄이 정한다(`kernelForRow`). 없는 줄은 틀린 서명과 같은 401 이다.
 */
const MAX_BYTES = 256 * 1024;

const TOO_LARGE = { error: "본문이 너무 커요. 256KiB까지 보낼 수 있어요." };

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
    const kernel = await kernelForRow({ kind: "project_trigger", id }, "app-event");
    const result = kernel === undefined
        ? { kind: "rejected" as const }
        : await receiveTriggerAppEvent(id, {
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
            return Response.json({ error: "꺼 둔 앱 이벤트예요. 프로젝트 설정에서 켠 뒤 보내 주세요." }, { status: 409 });
        case "inactive":
            return Response.json({ error: "이 앱 이벤트의 에이전트를 보관했어요." }, { status: 409 });
        case "duplicate":
            return Response.json({ duplicate: true });
        case "failed":
            return Response.json({ error: "세션을 열지 못했어요. 잠시 뒤 다시 보내 주세요." }, { status: 500 });
        case "ran":
            return Response.json({ sessionId: result.sessionId, threadId: result.threadId }, { status: 202 });
    }
}
