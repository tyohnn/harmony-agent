import type { WidgetShareOutcome } from "@os-playground/kernel";

/**
 * 앱 화면 공유의 창구들이 함께 쓰는 답(2026-11-10, 3a). 커널의 결과를 HTTP 로 옮긴다.
 *
 * ⚠ 볼 수 없는 세션 · 남의 조직의 공유는 늘 404 다(`missing`). 거부와 부재를 구분하지 않는다. 남이 만든 공유를 끝내면 403 이다.
 * ⚠ DM · 비공개 채널의 화면을 확인 없이 공유하면 409 와 `reason: "needs-confirm"` 이다. 창이 확인을 받고 `confirm: true` 로 다시 보낸다.
 * ⚠ 조직 소유자가 공개 링크를 막았으면 켜기는 409 와 `reason: "public-links-off"` 다(7단계).
 * ⚠ 세션의 실행 주체가 아닌 사람(보기만 하는 사람)이 화면을 공유하면 403 과 `reason: "view-only"` 다(보안 리뷰 2026-11-18).
 */
export const shareResponse = <T>(outcome: WidgetShareOutcome<T>, status = 200): Response =>
{
    if (outcome.ok)
    {
        return outcome.value === true ? new Response(null, { status: 204 }) : Response.json(outcome.value, { status });
    }

    switch (outcome.reason)
    {
        case "missing":
            return Response.json({ error: "이 링크로는 화면을 찾을 수 없어요. 링크를 보낸 사람에게 새 링크를 받아 주세요." }, { status: 404 });
        case "forbidden":
            return Response.json({ error: "공유한 사람이나 조직 소유자만 공유를 끝낼 수 있어요." }, { status: 403 });
        case "needs-confirm":
            return Response.json({ error: "이 세션을 볼 수 없는 조직 멤버도 이 화면을 볼 수 있어요.", reason: "needs-confirm" }, { status: 409 });
        case "public-links-off":
            return Response.json({ error: "이 조직에서는 공개 링크를 쓸 수 없어요.", reason: "public-links-off" }, { status: 409 });
        case "view-only":
            return Response.json({ error: "프로젝트를 만든 사람이나 이 대화를 연 사람만 화면을 공유할 수 있어요.", reason: "view-only" }, { status: 403 });
        case "too-large":
            return Response.json({ error: "화면이 너무 커서 공유하지 못했어요." }, { status: 413 });
        case "unavailable":
            return Response.json({ error: "앱에서 화면을 읽을 수 없었어요. 잠시 뒤 다시 공유해 주세요." }, { status: 502 });
    }
};

/**
 * 공개 링크의 답과 쪽에 거는 머리(3b). 저장하지 않고, 검색에 싣지 않으며, 다른 출처로 가는 요청에 주소(키)를 싣지 않는다.
 * 쪽(`/p/[token]`)에는 `next.config.ts` 가 같은 값을 건다
 */
export const PUBLIC_HEADERS: Readonly<Record<string, string>> = {
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
};
