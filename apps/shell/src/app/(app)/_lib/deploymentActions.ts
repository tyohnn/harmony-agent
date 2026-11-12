"use server";

import { Option, Schema } from "effect";
import { refresh } from "next/cache";

import { POST as hirePost } from "@/app/api/agents/[id]/instances/route";
import { DELETE as unsubscribeDelete, PUT as subscribePut } from "@/app/api/deployments/[id]/app-events/[appId]/route";
import { POST as archivePost } from "@/app/api/deployments/[id]/archive/route";
import { POST as computerPost } from "@/app/api/deployments/[id]/computer/route";
import { POST as pausePost } from "@/app/api/deployments/[id]/pause/route";
import { PATCH as deploymentPatch } from "@/app/api/deployments/[id]/route";
import { POST as runPost } from "@/app/api/deployments/[id]/run/route";
import { POST as secretPost } from "@/app/api/deployments/[id]/secret/route";
import { POST as unpausePost } from "@/app/api/deployments/[id]/unpause/route";
import { InstanceRow, type DeploymentDraft, type DeploymentRow } from "@/lib/agentsApi";
import { ComputerView } from "@/lib/environmentsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 배포의 바꾸기(Server Action, 2026-11-12). 배포 만들기 · 배포의 환경 바꾸기 · 컴퓨터 다시 띄우기와 상태 바꾸기 · 지금 실행 · 웹훅 · 앱 이벤트 구독을
 * 화면이 `useTransition` 안에서 부른다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 부르지 않고 창구의 처리기를 그대로 부른다(`readRoute`). 인자는 브라우저가 보낸 값이라
 *    창구의 몸으로 실어 관문(`asPerson`) · 몸의 검증 · 커널의 판정 · 오류 문구가 창구와 한 길을 지나게 한다.
 * ⚠ 그 자리에서 바꾸는 것(환경 · 다시 띄우기 · 상태 · 웹훅이 오면 · 앱 이벤트)은 실패해도 `refresh()` 한다. 그사이 배포가 바뀌었을 수 있어 서버가 다시 그려야 맞는다.
 *    배포 만들기는 끝나면 화면이 에이전트로 옮겨 가므로 다시 그리지 않는다.
 */
const Created = Schema.Struct({ id: Schema.String });

const done = <A>(sent: Sent<A>): Sent<A> =>
{
    refresh();

    return sent;
};

/** 이 에이전트로 배포를 만든다(코드 안에서는 고용 · 인스턴스) */
export async function createDeploymentAction(agentId: string, draft: DeploymentDraft): Promise<Sent<typeof Created.Type>>
{
    return readRoute(Created, hirePost, paths.hireApi(agentId), { method: "POST", params: { id: agentId }, body: draft });
}

/** 배포가 가리키는 환경을 바꾼다. 떠 있는 컴퓨터는 옛 설정으로 남고, 배포 카드가 「배포의 환경이 바뀌었어요」를 알린다 */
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

/** 배포를 일시 중지하거나 다시 시작하거나 보관한다. 바꾸지 못했으면 까닭이 `error` 로 온다(코디네이터인 배포의 보관 등) */
export async function setDeploymentStatusAction(deploymentId: string, action: string): Promise<Sent<DeploymentRow>>
{
    const decoded = Schema.decodeUnknownOption(StatusAction)(action);

    if (Option.isNone(decoded))
    {
        return { ok: false, status: 404, error: "배포의 상태를 바꾸지 못했어요. 다시 해 주세요." };
    }

    return done(await readRoute(InstanceRow, STATUS_HANDLERS[decoded.value], paths.deploymentStatusApi(deploymentId, decoded.value), { method: "POST", params: { id: deploymentId } }));
}

/** 배포를 지금 실행한다. 연 세션의 번호가 온다. 실행 기록은 화면이 다시 읽는다 */
export async function runDeploymentAction(deploymentId: string): Promise<Sent<typeof Created.Type>>
{
    return readRoute(Created, runPost, paths.runDeploymentApi(deploymentId), { method: "POST", params: { id: deploymentId } });
}

/** 웹훅이 오면 할 일(새 세션 · 마지막 세션 잇기)을 바꾼다 */
export async function setHookTargetAction(deploymentId: string, hookTarget: string): Promise<Sent<DeploymentRow>>
{
    return done(await readRoute(InstanceRow, deploymentPatch, paths.deploymentApi(deploymentId), { method: "PATCH", params: { id: deploymentId }, body: { hookTarget } }));
}

const Secret = Schema.Struct({ secret: Schema.String });

/** 배포의 웹훅 비밀. 없으면 이때 만들고, `rotate` 면 새로 만든다. 화면에 보이기만 하고 서버 화면은 바뀌지 않아 다시 그리지 않는다 */
export async function deploymentSecretAction(deploymentId: string, rotate: boolean): Promise<Sent<typeof Secret.Type>>
{
    return readRoute(Secret, secretPost, paths.deploymentSecretApi(deploymentId), { method: "POST", params: { id: deploymentId }, body: { rotate } });
}

/** 앱의 이벤트를 골라 이 배포가 구독하거나 구독을 바꾼다 */
export async function subscribeAppEventsAction(deploymentId: string, appId: string, events: ReadonlyArray<string>): Promise<Sent<unknown>>
{
    return done(await readRoute(Schema.Unknown, subscribePut, paths.deploymentAppEventApi(deploymentId, appId), { method: "PUT", params: { id: deploymentId, appId }, body: { events } }));
}

/** 앱 구독을 끊는다 */
export async function unsubscribeAppEventsAction(deploymentId: string, appId: string): Promise<Sent<unknown>>
{
    return done(await readRoute(Schema.Unknown, unsubscribeDelete, paths.deploymentAppEventApi(deploymentId, appId), { method: "DELETE", params: { id: deploymentId, appId } }));
}
