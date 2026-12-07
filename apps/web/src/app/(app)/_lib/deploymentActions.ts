"use server";

import { Option, Schema } from "effect";
import { refresh } from "next/cache";

import type { DeploymentToolPermissions } from "@os-playground/agents";

import { POST as hirePost } from "@/app/api/agents/[id]/instances/route";
import { POST as archivePost } from "@/app/api/deployments/[id]/archive/route";
import { POST as computerPost } from "@/app/api/deployments/[id]/computer/route";
import { POST as pausePost } from "@/app/api/deployments/[id]/pause/route";
import { PATCH as deploymentPatch } from "@/app/api/deployments/[id]/route";
import { POST as runPost } from "@/app/api/deployments/[id]/run/route";
import { PUT as toolPermissionsPut } from "@/app/api/deployments/[id]/tool-permissions/route";
import { POST as unpausePost } from "@/app/api/deployments/[id]/unpause/route";

import { AgentInstanceRow, type DeploymentDraft, type DeploymentRow } from "@/lib/agentsApi";
import { DeploymentToolsView } from "@/lib/appCatalog";
import { ComputerView } from "@/lib/environmentsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 고용한 에이전트의 바꾸기(Server Action, 2026-11-12). 에이전트 고용하기 · 고용한 에이전트의 환경 바꾸기 · 도구 권한(2026-11-18) · 컴퓨터 재시작와 상태 바꾸기 · 지금 실행 · 웹훅 · 앱 이벤트 구독을
 * 화면이 `useTransition` 안에서 호출한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`). 인자는 브라우저가 보낸 값이라
 *    창구의 몸으로 실어 관문(`asPerson`) · 몸의 검증 · 커널의 판정 · 오류 문구가 창구와 한 길을 지나게 한다.
 * ⚠ 그 자리에서 바꾸는 것(환경 · 재시작 · 상태 · 웹훅이 오면 · 앱 이벤트)은 실패해도 `refresh()` 한다. 그사이 고용한 에이전트가 바뀌었을 수 있어 서버가 다시 그려야 맞는다.
 *    에이전트 고용하기는 끝나면 화면이 에이전트로 옮겨 가므로 다시 그리지 않는다.
 */
const Created = Schema.Struct({ id: Schema.String });

const done = <A>(sent: Sent<A>): Sent<A> =>
{
    refresh();

    return sent;
};

/** 이 에이전트로 고용한 에이전트를 만든다(코드 안에서는 `hire` · 인스턴스) */
export async function createDeploymentAction(agentId: string, draft: DeploymentDraft): Promise<Sent<typeof Created.Type>>
{
    return readRoute(Created, hirePost, paths.hireApi(agentId), { method: "POST", params: { id: agentId }, body: draft });
}

/** 고용한 에이전트가 가리키는 환경을 바꾼다. 떠 있는 컴퓨터는 옛 설정으로 남고, 고용한 에이전트 카드가 「고용한 에이전트의 환경이 바뀌었어요」를 알린다 */
export async function setDeploymentEnvironmentAction(deploymentId: string, environmentId: string): Promise<Sent<typeof Created.Type>>
{
    return done(await readRoute(Created, deploymentPatch, paths.deploymentApi(deploymentId), { method: "PATCH", params: { id: deploymentId }, body: { environmentId } }));
}

/** 지금 환경의 설정으로 컴퓨터를 다시 띄운다 */
export async function restartComputerAction(deploymentId: string): Promise<Sent<typeof ComputerView.Type>>
{
    return done(await readRoute(ComputerView, computerPost, paths.deploymentComputerApi(deploymentId), { method: "POST", params: { id: deploymentId }, body: { action: "restart" } }));
}

const STATUS_HANDLERS = { pause: pausePost, unpause: unpausePost, archive: archivePost } as const;

const StatusAction = Schema.Literals(["pause", "unpause", "archive"]);

/** 고용한 에이전트를 일시 중지하거나 다시 시작하거나 보관한다. 바꾸지 못했으면 이유가 `error` 로 온다(코디네이터인 고용한 에이전트의 보관 등) */
export async function setDeploymentStatusAction(deploymentId: string, action: string): Promise<Sent<DeploymentRow>>
{
    const decoded = Schema.decodeUnknownOption(StatusAction)(action);

    if (Option.isNone(decoded))
    {
        return { ok: false, status: 404, error: "고용한 에이전트의 상태를 바꾸지 못했어요. 다시 해 주세요." };
    }

    return done(await readRoute(AgentInstanceRow, STATUS_HANDLERS[decoded.value], paths.deploymentStatusApi(deploymentId, decoded.value), { method: "POST", params: { id: deploymentId } }));
}

/** 고용한 에이전트를 지금 실행한다. 연 세션의 번호가 온다. 화면은 그 세션으로 옮겨 간다 */
export async function runDeploymentAction(deploymentId: string): Promise<Sent<typeof Created.Type>>
{
    return readRoute(Created, runPost, paths.runDeploymentApi(deploymentId), { method: "POST", params: { id: deploymentId } });
}

/** 고용한 에이전트의 도구 권한을 통째로 바꾼다(2026-11-18). 다음 턴부터 걸리고, 바뀐 「도구 권한」 탭의 값이 온다 */
export async function setDeploymentToolsAction(deploymentId: string, permissions: DeploymentToolPermissions): Promise<Sent<DeploymentToolsView>>
{
    return done(await readRoute(DeploymentToolsView, toolPermissionsPut, paths.deploymentToolPermissionsApi(deploymentId), { method: "PUT", params: { id: deploymentId }, body: { permissions } }));
}
