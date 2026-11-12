"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import { POST as hirePost } from "@/app/api/agents/[id]/instances/route";
import { POST as computerPost } from "@/app/api/deployments/[id]/computer/route";
import { PATCH as deploymentPatch } from "@/app/api/deployments/[id]/route";
import type { DeploymentDraft } from "@/lib/agentsApi";
import { ComputerView } from "@/lib/environmentsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 배포의 바꾸기(Server Action, 2026-11-12). 배포 만들기 · 배포의 환경 바꾸기 · 컴퓨터 다시 띄우기를 화면이 `useTransition` 안에서 부른다
 * (`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 부르지 않고 창구의 처리기를 그대로 부른다(`readRoute`). 인자는 브라우저가 보낸 값이라
 *    창구의 몸으로 실어 관문(`asPerson`) · 몸의 검증 · 커널의 판정 · 오류 문구가 창구와 한 길을 지나게 한다.
 * ⚠ 그 자리에서 바꾸는 둘(환경 · 다시 띄우기)은 실패해도 `refresh()` 한다. 그사이 배포가 바뀌었을 수 있어 서버가 다시 그려야 맞는다.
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
