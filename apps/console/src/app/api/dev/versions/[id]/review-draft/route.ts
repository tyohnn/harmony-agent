import { connection } from "next/server";

import { reviewDraftView, saveReviewDraft } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 제출 전 판의 리뷰 초안(7c-3). GET 은 저장한 초안과 묶음이 정한 나라 · 번역 · 릴리스 노트 · 데모 영상을, PUT 은 초안(`videoUrl` · `releaseNotes`)을 적는다.
 *
 * ⚠ 리뷰 계정은 받지 않는다. 계정은 낼 때만 받아 봉인한다.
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
