import { GET as purposeGet } from "@/app/api/channels/[kind]/[id]/purpose/route";
import { GET as rulesGet } from "@/app/api/projects/[id]/rules/route";
import { GET as triggersGet } from "@/app/api/projects/[id]/triggers/route";
import { paths } from "@/lib/paths";
import { serverTabFrom } from "@/lib/projectTabs";
import type { Sent } from "@/lib/request";
import { ChannelPurpose, ProjectRules } from "@/lib/teamsApi";
import { ProjectTriggers } from "@/lib/triggersApi";
import type { Params } from "@/lib/urlState";

import { readRoute } from "../../_lib/route";

/**
 * 프로젝트 화면 오른쪽의 서버 탭(`?tab=`)이 그리는 값(2026-11-18, `lib/projectTabs.ts`). 연 탭의 값만 읽는다(`.claude/rules/data-fetching.md`).
 *
 * - 설정(`?tab=settings`): 목적 · 규칙 · 프로젝트의 트리거.
 *
 * ⚠ 읽지 못한 값은 `undefined` 이고 탭은 그 칸을 세우지 않는다. 탭이 닫혀 있으면 아무것도 읽지 않는다.
 */
export interface ProjectSettingsValues
{
    readonly purpose: ChannelPurpose | undefined;
    readonly rules: ProjectRules | undefined;
    readonly triggers: ProjectTriggers | undefined;
}

export interface ProjectTabValues
{
    readonly settings?: ProjectSettingsValues;
}

const valueOf = <A>(sent: Sent<A>): A | undefined => (sent.ok ? sent.value : undefined);

const loadSettings = async (id: string): Promise<ProjectSettingsValues> =>
{
    const [purpose, rules, triggers] = await Promise.all([
        readRoute(ChannelPurpose, purposeGet, paths.channelPurposeApi("project", id), { params: { kind: "project", id } }),
        readRoute(ProjectRules, rulesGet, paths.projectRulesApi(id), { params: { id } }),
        readRoute(ProjectTriggers, triggersGet, paths.projectTriggersApi(id), { params: { id } }),
    ]);

    return { purpose: valueOf(purpose), rules: valueOf(rules), triggers: valueOf(triggers) };
};

export const loadProjectTab = async (id: string, search: Params): Promise<ProjectTabValues> =>
{
    const tab = serverTabFrom(search);

    return tab === "settings" ? { settings: await loadSettings(id) } : {};
};
