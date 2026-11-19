import { randomUUID } from "node:crypto";

import { triggerTitle, type ProjectTrigger } from "@os-playground/agents";

import { callIntoThread } from "./channels";
import type { KernelConfig } from "./config";
import { payloadOf } from "./wake";

/**
 * 프로젝트의 트리거 줄 하나를 실행하는 길(2026-11-18). 스케줄러 · 웹훅(`project-triggers.ts`)과 앱 이벤트(`trigger-app-events.ts`)가 함께 지난다.
 *
 * ⚠ **꺼 둔 줄은 실행하지 않는다**(`disabled`). **보관한 고용한 에이전트 · 보관한 에이전트 정의의 줄도 실행하지 않는다**(`inactive`).
 * ⚠ 실행 한 줄을 먼저 잡는다. 같은 줄의 같은 번호는 DB 가 한 번만 받아 실행하는 쪽이 둘이어도 세션은 하나다(`duplicate`).
 * ⚠ 사람 없이 실행되는 길이라 세션은 연 사람 없이 선다. 프로젝트의 주인은 그 스레드를 「세션」 탭에서 본다.
 * ⚠ **말에 그 줄의 번호(`trigger`)를 적고 보낸 이는 싣지 않는다.** 말한 사람이 없는 말로 시작한 턴이라 사람이 없는 턴이고, 「늘 묻기」를 허용으로
 *    싣는다(`turn-real.ts`, 도메인의 `unattendedTurn`). 그 스레드에 사람이 답해 시작한 턴은 사람이 있는 턴이다.
 */
const scopeOf = (projectId: string) => ({ kind: "project", projectId }) as const;

export type FireResult =
    | { readonly kind: "ran"; readonly sessionId: string; readonly threadId: string }
    /** 꺼 둔 줄이다 */
    | { readonly kind: "disabled" }
    /** 줄의 고용한 에이전트나 그 에이전트 정의를 보관했거나 없다 */
    | { readonly kind: "inactive" }
    /** 같은 줄의 같은 번호를 이미 실행했다 */
    | { readonly kind: "duplicate" }
    /** 실행 한 줄은 잡았지만 스레드를 열지 못했다 */
    | { readonly kind: "failed" };

/** 줄의 에이전트를 실행할 수 있는가. 보관한 고용한 에이전트 · 보관한 에이전트 정의 · 없는 고용한 에이전트는 실행하지 않는다 */
const runnable = async (trigger: ProjectTrigger, config: KernelConfig): Promise<boolean> =>
{
    const instance = await config.store.getAgentInstance(config.tenantId, trigger.instanceId);
    const agent = instance === undefined ? undefined : await config.store.getAgent(config.tenantId, instance.agentId);

    return instance !== undefined && instance.status !== "archived" && agent !== undefined && agent.archived !== true;
};

/**
 * 줄 하나를 실행한다. 실행 한 줄을 먼저 잡고, 그 에이전트의 이름으로 프로젝트 채널에 말의 첫 줄을 남긴 뒤 그 아래 스레드 세션을 연다.
 * 웹훅 · 앱 이벤트면 본문을 파일 하나(`<attachment>.json` · `<attachment>.txt`)로 붙인다.
 */
export const fire = async (trigger: ProjectTrigger, key: string, payload: { readonly body: string; readonly attachment: string } | undefined, config: KernelConfig, now: Date): Promise<FireResult> =>
{
    if (!trigger.enabled)
    {
        return { kind: "disabled" };
    }

    if (!(await runnable(trigger, config)))
    {
        return { kind: "inactive" };
    }

    if (!(await config.store.claimTriggerRun(config.tenantId, { triggerId: trigger.id, key, at: now.toISOString() })))
    {
        return { kind: "duplicate" };
    }

    const root = await config.store.addChannelMessage(config.tenantId, {
        id: randomUUID(),
        channel: scopeOf(trigger.projectId),
        author: { type: "instance", instanceId: trigger.instanceId },
        text: triggerTitle(trigger.message),
        at: now.toISOString(),
    });
    const uploads = payload === undefined ? [] : payloadOf(payload.body, payload.attachment).uploads;
    const replied = root === undefined ? undefined : await callIntoThread(root.id, trigger.instanceId, { text: trigger.message, uploads, trigger: { id: trigger.id } }, config).catch((error: unknown) =>
    {
        console.error(`[kernel] 트리거의 스레드를 열지 못했어요(${trigger.id})`, error);

        return undefined;
    });

    return root !== undefined && (replied?.kind === "started" || replied?.kind === "continued") ? { kind: "ran", sessionId: replied.sessionId, threadId: root.id } : { kind: "failed" };
};
