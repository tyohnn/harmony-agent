import type { Principal } from "@os-playground/agents";
import type { AppContext, Decision } from "@os-playground/session";

import type { PreparedMessage } from "./registry";

/**
 * 턴을 Workflow 의 실행으로 넘기는 포트(2026-11-07, `docs/decisions/2026-11-06-에이전트의-턴은-Workflow-SDK-의-단계로-나눠-실행하고-durable-harness-는-쓰지-않는다.md`).
 * 커널은 워크플로를 모른다. 셸이 시작할 때 `KERNEL_DURABLE=workflow` 이면 `installDurable` 로 `start()` 와 `resumeHook()` 을 넣는다(`apps/shell/src/instrumentation.ts`).
 *
 * ⚠ **담아 보내는 값은 모두 직렬화된다.** 함수 · 설정(`KernelConfig`)을 담지 않고 조직 · 호출한 쪽 · 세션 번호만 담아, 단계가 제 인스턴스에서 설정을 다시 세운다.
 * ⚠ 넣지 않으면 턴은 지금처럼 이 서버의 메모리에서 끝까지 실행된다.
 */
export interface DurableTurn
{
    readonly tenantId: string;
    readonly principal: Principal;
    readonly sessionId: string;
    /** 턴의 말. 실행한 턴의 선택할 것은 이미 정해 실었다 */
    readonly message: PreparedMessage;
    /** 이 턴의 `user.said` 가 DB 에서 몇 번째 이벤트인지 */
    readonly start: number;
    /** 이 세션의 몇 번째 차례인지(0부터) */
    readonly index: number;
    /** `user.said` 앞에 화면이 붙여 둔 문맥 */
    readonly appContext: ReadonlyArray<AppContext>;
}

export interface DurablePort
{
    /** 턴 하나의 실행을 열고 곧바로 돌아온다 */
    readonly start: (turn: DurableTurn) => Promise<void>;
    /** 맡겨 둔 질문의 답을 그 실행에 넘긴다. 실행이 아직 그 답을 기다리지 않으면 `false` */
    readonly resume: (token: string, decision: Decision) => Promise<boolean>;
}

const holder = globalThis as typeof globalThis & { osPlaygroundDurable?: DurablePort };

export const installDurable = (port: DurablePort | undefined): void =>
{
    holder.osPlaygroundDurable = port;
};

export const durablePort = (): DurablePort | undefined => holder.osPlaygroundDurable;

/** 맡겨 둔 승인 질문 하나를 기다리는 훅의 토큰. 토큰은 권한이 아니다. 답을 넘기기 전에 그 턴을 시작한 사람인지 판정한다 */
export const approvalToken = (sessionId: string, requestId: string): string => `approval:${sessionId}:${requestId}`;
