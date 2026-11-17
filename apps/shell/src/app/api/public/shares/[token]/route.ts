import { connection } from "next/server";

import { kernelEnv, publicShare, publicUrl, widgetSandbox } from "@os-playground/kernel";

import { PUBLIC_HEADERS } from "../../../_lib/shares";

/**
 * 공개 링크로 연 화면(2026-11-10, 3b). 로그인 없이 호출하는 창구라 `asPerson` 으로 감싸지 않고, 키의 해시가 공유와 그 조직을 정한다.
 * 답은 앱 이름 · 공유한 때 · 복사본(`share`)과 그 화면을 열 샌드박스 프록시 주소(`sandbox`)다.
 *
 * ⚠ DB 만 읽고 앱 서버를 호출하지 않는다. 틀린 키 · 끈 링크 · 끝낸 공유 · 만든 사람이 조직에서 빠진 공유는 모두 404 이고 어느 조직인지 말하지 않는다.
 * ⚠ 답은 저장하지 않고(`no-store`) 검색에 노출하지 않는다(`noindex`).
 * ⚠ 프록시 주소의 부모는 Referer 가 아니라 서버가 아는 셸의 출처(`publicUrl`)로 서명한다. 키만 가진 누구나 호출하는 창구라 Referer 를 속여
 *    남의 사이트를 부모로 한 서명을 받지 못하게 한다(보안 리뷰 2026-11-10).
 */
type Params = { params: Promise<{ token: string }> };

export const GET = async (_request: Request, { params }: Params): Promise<Response> =>
{
    await connection();

    const { token } = await params;
    const outcome = await publicShare(token, kernelEnv().store);

    return outcome.ok
        ? Response.json({ share: outcome.value, sandbox: widgetSandbox(outcome.value.snapshot.appId, outcome.value.snapshot.resource.meta, new URL(publicUrl()).origin) }, { headers: PUBLIC_HEADERS })
        : Response.json({ error: "이 링크로는 화면을 찾을 수 없어요. 링크를 보낸 사람에게 새 링크를 받아 주세요." }, { status: 404, headers: PUBLIC_HEADERS });
};
