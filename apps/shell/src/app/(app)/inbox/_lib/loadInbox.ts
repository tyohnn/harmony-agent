import { Schema } from "effect";

import { GET as inboxGet } from "@/app/api/inbox/route";
import { GET as instancesGet } from "@/app/api/instances/route";
import { deploymentNames, InboxDeployment, Notice } from "@/lib/inboxApi";
import { paths } from "@/lib/paths";

import { readRoute } from "../../_lib/route";

/**
 * 받은편지함이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 목록에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 알림을 읽지 못하면 `undefined` 다. 화면은 「읽지 못했어요」를 세운다. 배포된 에이전트 이름은 읽지 못해도 알림은 그린다(이름 없이 선다).
 * ⚠ 새 알림이 오거나 읽음이 바뀌면 셸의 신호(`ShellLive`)가 서버가 이 읽기를 다시 하게 한다. 시계로 다시 호출하지 않는다.
 */
export interface InboxView
{
    readonly notices: ReadonlyArray<Notice> | undefined;
    readonly deployments: Readonly<Record<string, string>>;
}

export const loadInbox = async (): Promise<InboxView> =>
{
    const [notices, deployments] = await Promise.all([
        readRoute(Schema.Array(Notice), inboxGet, paths.inboxApi(), { params: {} }),
        readRoute(Schema.Array(InboxDeployment), instancesGet, paths.instancesApi(), { params: {} }),
    ]);

    return { notices: notices.ok ? notices.value : undefined, deployments: deployments.ok ? deploymentNames(deployments.value) : {} };
};
