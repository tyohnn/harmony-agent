import { connection } from "next/server";

import { appEventChoices } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 배포 카드의 「앱 이벤트」. 설치한 앱마다 보내는 이벤트와 이 배포의 구독을 돌려준다. 구독의 비밀은 담지 않는다.
 *
 * ⚠ 배포를 실행하는 권한(`agent.wake`)이 있는 앱만 그 앱 서버에 이벤트의 목록을 묻는다.
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const choices = await appEventChoices((await params).id, kernel);

    return choices === undefined ? Response.json({ error: "배포가 없어요." }, { status: 404 }) : Response.json(choices);
});
