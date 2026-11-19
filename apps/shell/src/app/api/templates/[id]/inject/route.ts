import { connection } from "next/server";

import { injectTemplate, introduceMembers } from "@os-playground/kernel";

import { introductionText } from "@/lib/templates";

import { invalid, NO_TEMPLATE, NOT_MEMBER, organizationsOf, readInjection } from "../../../_lib/templates";
import { asPerson } from "../../../_lib/kernel";

/**
 * 템플릿 넣기. `GET` 은 마법사가 선택할 조직(호출한 사람이 구성원인 조직들)과 조직마다 승인자로 선택할 사람을, `POST` 는 그 조직에 넣고
 * 넣은 팀원의 소개를 팀 채널에 올린다.
 *
 * ⚠ **소개는 넣은 직후 이 창구가 올린다.** 넣은 결과의 소개 목록(팀 코디네이터부터)으로 글을 짓고, 그 배포된 에이전트가 쓴 메시지로 남긴다
 *    (`introduceMembers`). 화면이 따로 호출하면 넣기와 업로드 사이에 창이 닫혀 소개 없이 팀만 남을 수 있고, 아무 글이나 배포된 에이전트의 이름으로
 *    올리는 창구를 열어야 한다.
 * ⚠ 계획이 서지 않으면 아무것도 만들지 않고 고칠 곳을 422 로 돌려준다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const organizations = await organizationsOf(kernel);

    return Response.json({ organizations, people: organizations.find((organization) => organization.id === kernel.tenantId)?.people ?? [] });
});

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const read = await readInjection(request, (await params).id, kernel);

    if (read.kind === "bad")
    {
        return read.response;
    }

    const injected = await injectTemplate(read.request, kernel);

    switch (injected.kind)
    {
        case "unknown_template":
            return Response.json(NO_TEMPLATE, { status: 404 });
        case "not_member":
            return Response.json(NOT_MEMBER, { status: 403 });
        case "invalid":
            return invalid(injected.issues);
        case "injected":
            break;
    }

    const introduced = await introduceMembers(injected.team.id, injected.introductions.map((intro) => ({ instanceId: intro.instanceId, text: introductionText(intro) })), kernel);

    return Response.json({
        teamId: injected.team.id,
        introduced: introduced.kind === "introduced" ? introduced.ids.length : 0,
        missingApps: injected.missingApps,
        unknownPlaceholders: injected.unknownPlaceholders,
    }, { status: 201 });
});
