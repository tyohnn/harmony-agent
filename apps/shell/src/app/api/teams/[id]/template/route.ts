import { connection } from "next/server";

import { getTemplate, teamTemplate } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";
import { actorNames } from "../../../_lib/people";

/**
 * 팀이 실행되는 템플릿. 템플릿을 넣어 만든 팀이면 출처(템플릿 · 버전) · 넣은 때 · 승인자와, 새 프로젝트가 따를 프로젝트 템플릿을 준다.
 * 템플릿 없이 만든 팀이면 `null` 이다.
 *
 * ⚠ 출처의 이름은 같은 조직의 템플릿일 때만 찾는다. 다른 조직의 템플릿이면 번호만 있고, 출처가 삭제됐어도 이 팀은 넣은 내용으로 실행된다.
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const link = await teamTemplate((await params).id, kernel);

    if (link === undefined)
    {
        return Response.json(null);
    }

    const local = link.source.tenantId === kernel.tenantId;
    const [source, names] = await Promise.all([local ? getTemplate(link.source.templateId, kernel) : undefined, actorNames(kernel)]);
    const { project } = link.content;

    return Response.json({
        source: { templateId: link.source.templateId, version: link.source.version, local: source !== undefined, ...(source === undefined ? {} : { name: source.content.name }) },
        name: link.content.name,
        injectedAt: link.injectedAt,
        approvers: link.approvers.map((approver) => ({
            label: link.content.approvals.find((slot) => slot.key === approver.slot)?.label ?? approver.slot,
            name: names.users[approver.userId] ?? "사람",
        })),
        project: { folders: project.folders, files: project.files.map((file) => file.path), ...(project.firstMessage === undefined ? {} : { firstMessage: project.firstMessage }) },
    });
});
