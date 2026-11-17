import { connection } from "next/server";

import { reviewDraftView, saveReviewDraft } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 제출 전 버전의 리뷰 초안(7c-3). GET 은 저장한 초안 · 심사용 메일과 패키지가 정한 나라 · 번역 · 릴리스 노트 · 데모 영상을, PUT 은 초안(`videoUrl` ·
 * `releaseNotes` · `account`)을 적는다.
 *
 * ⚠ **리뷰 계정은 비밀번호를 담는다.** 받은 본문을 로그에 남기거나 되돌려 주지 않는다. 커널이 봉인하고, 답에는 비밀번호 없이 `hasPassword` 만 담는다.
 */
type Params = { params: Promise<{ id: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const view = await reviewDraftView((await params).id, kernel);

    return view === undefined ? Response.json({ error: "버전을 찾지 못했어요." }, { status: 404 }) : Response.json(view);
});

export const PUT = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const saved = await saveReviewDraft((await params).id, await request.json().catch(() => null), kernel);

    return saved.ok ? Response.json(saved.draft) : Response.json({ error: saved.reason }, { status: saved.status });
});
