/**
 * 승인을 기다리는 세션의 질문 찾기(2026-11-18). 프로젝트 채널을 뜰 때(`record/channel.mjs`) 승인 카드가 선 세션에 시나리오의 답을 넘기려고 쓴다.
 *
 * ⚠ 이벤트의 흐름(SSE)은 끝나지 않으므로 처음부터 `windowMs` 동안 읽고 끊는다. 끊는 순간에 반만 읽은 줄은 버린다.
 */

/** 이벤트의 흐름을 처음부터 잠깐 읽어 아직 답하지 않은 승인의 질문 번호를 돌려준다 */
export const unansweredAsks = async (eventsUrl, cookie, windowMs = 2000) =>
{
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), windowMs);
    let buffer = "";

    try
    {
        const response = await fetch(eventsUrl, { headers: { cookie, "last-event-id": "-1" }, signal: controller.signal });
        const reader = response.body.getReader();
        const decoder = new TextDecoder();

        while (true)
        {
            const { value, done } = await reader.read();

            if (done)
            {
                break;
            }

            buffer += decoder.decode(value, { stream: true });
        }
    }
    catch
    {
        // 정한 시간이 지나 끊었다. 그때까지 읽은 것으로 셈한다
    }
    finally
    {
        clearTimeout(timer);
    }

    return pendingIn(buffer);
};

/** SSE 의 글에서 아직 답하지 않은 승인의 질문 번호. 순수 판정이라 `node --test` 로 잰다 */
export const pendingIn = (text) =>
{
    const asked = [];
    const answered = new Set();

    for (const line of text.split("\n").filter((each) => each.startsWith("data: ")))
    {
        let event;

        try
        {
            event = JSON.parse(line.slice(6)).event;
        }
        catch
        {
            continue;
        }

        if (event?.kind === "permission.asked")
        {
            asked.push(event.requestId);
        }

        if (event?.kind === "permission.answered")
        {
            answered.add(event.requestId);
        }
    }

    return asked.filter((requestId) => !answered.has(requestId));
};
