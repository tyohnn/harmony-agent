import { connection } from "next/server";

import { developerRecords } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 개발자 대시보드의 기록(9단계). 앱이 쓰인 세션을 그 앱이 지금 가진 권한의 범위로 담고, 도구와 서버 API 의 사용량을 함께 준다.
 *
 * ⚠ **실행 중의 앱 API 와 따로 선다.** 세션의 키(7단계)를 받지 않고, 세션 하나가 아니라 쌓인 기록 전체를 본다.
 * ⚠ **이 창구는 항상 가명이다.** 사람과 에이전트의 이름을 앱마다 다른 가명으로 바꾼다. 가명을 끄는 방법은 열지 않았다.
 * ⚠ 로그인이 없는 셸이라 누구나 호출한다. 개발자 계정과 조직의 동의(「개발자에게 기록 보이기」)는 로그인이 들어올 때 이 문에 건다.
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const records = await developerRecords((await params).id, {}, kernel);

    return records === undefined ? Response.json({ error: "설치한 앱이 아니에요." }, { status: 404 }) : Response.json(records);
});
