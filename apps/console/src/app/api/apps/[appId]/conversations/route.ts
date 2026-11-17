import { connection } from "next/server";

import { sharedConversations } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 앱 하나의 공유된 세션(7d-3). 「개발자에게 세션 보여 주기」를 켠 조직의 대화만, 가명으로, 앱의 `conversation.read` 범위 안에서 준다.
 * 내 패키지가 아니면 404 다. `?tool=` · `?failed=1` · `?q=` 로 거르고 최근 세션 100개를 준다.
 */
type Params = { params: Promise<{ appId: string }> };

export const GET = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const search = new URL(request.url).searchParams;
    const result = await sharedConversations((await params).appId, {
        ...(search.get("tool") === null ? {} : { tool: search.get("tool") ?? "" }),
        failedOnly: search.get("failed") === "1",
        ...(search.get("q") === null ? {} : { query: search.get("q") ?? "" }),
    }, kernel);

    return result === undefined ? Response.json({ error: "내 앱에서 찾지 못했어요." }, { status: 404 }) : Response.json(result);
});
