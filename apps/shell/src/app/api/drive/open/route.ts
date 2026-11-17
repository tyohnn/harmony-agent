import { Option, Schema } from "effect";

import { openDriveLink } from "@os-playground/kernel";

import { NO_PATH, NO_SPACE, pathOf, spaceOf } from "../../_lib/drive";
import { asPerson } from "../../_lib/kernel";

/**
 * 드라이브의 링크 파일 하나를 연다(2026-11-06). `POST ?space=&path=` 의 본문은 `{ appId?, remember?, ask? }` 다.
 *
 * ⚠ 판정은 커널의 `openDriveLink` 가 한다. 파일을 읽는 판정은 드라이브 그대로이고, 열 앱은 지금 「드라이브 링크 열기」를 가진 앱 가운데 선택하며,
 *    지켜지는 앱은 호출한 사람의 연결로만 호출한다. 답은 그 결과를 그대로 담는다(`none` · `choose` · `connect` · `failed` · `opened`).
 * ⚠ 링크가 아닌 파일도 연다(2026-11-06). 파일은 형식으로 열 앱을 선택하고 없으면 `none`(200)이다. 읽지 못하는 파일은 404, 내용을 읽지 못하는 링크 파일은 400 이다. 앱이 열지 못한 것(`failed`)은 200 에 이유 문구(`error`)를 담는다.
 */
const Body = Schema.Struct({ appId: Schema.optionalKey(Schema.String), remember: Schema.optionalKey(Schema.Boolean), ask: Schema.optionalKey(Schema.Boolean) });

// ⚠ 링크와 파일이 함께 쓰는 문구다. 셸의 파일 방식(`LinkView`)이 「링크」 · 「새 탭」을 파일에 맞게 바꿔 보인다
const CANNOT_OPEN = "이 앱으로는 링크를 열 수 없어요. 새 탭으로 열어 주세요.";

/** ⚠ 링크를 여는 도구가 읽기 전용이 아니면(`not-read-only`) 열지 않는다(보안 리뷰 2026-11-06). 사람에게는 열 수 없다는 것과 다음 방법만 보인다 */
const FAILED: Readonly<Record<string, string>> = {
    "no-widget": CANNOT_OPEN,
    "not-found": CANNOT_OPEN,
    "not-read-only": CANNOT_OPEN,
    "missing-app": "이 앱은 설치돼 있지 않아요. 다른 앱을 선택해 주세요.",
};

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const space = spaceOf(request);
    const path = pathOf(request);
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));

    if (space === undefined)
    {
        return NO_SPACE();
    }

    if (path === null)
    {
        return NO_PATH();
    }

    const choice = Option.getOrElse(body, () => ({}));
    const opened = await openDriveLink(space, path, choice, kernel);

    switch (opened.kind)
    {
        case "missing":
            return Response.json({ error: "파일을 찾지 못했어요." }, { status: 404 });
        case "invalid":
            return Response.json({ error: opened.reason }, { status: 400 });
        case "failed":
            return Response.json({ ...opened, error: FAILED[opened.reason] ?? "앱이 이 링크를 열지 못했어요. 새 탭으로 열어 주세요." });
        default:
            return Response.json(opened);
    }
});
