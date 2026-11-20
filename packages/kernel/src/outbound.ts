import type { OutboundEvent } from "@os-playground/agents";

/**
 * 밖으로 알리는 고용한 에이전트 이벤트의 갈고리. 고용한 에이전트의 상태가 바뀌면 Managed Agents 웹훅의
 * 이름(`deployment.paused` · `deployment.archived` 등)으로 이벤트 하나를 낸다. 실행 이벤트(`deployment_run.*`)는 실행 기록과 함께 걷었다(2026-11-19).
 *
 * ⚠ **여기서는 보내지 않는다.** 앱에 웹훅을 보내는 일(7단계의 앱 웹훅 발신)이 이 갈고리를 듣는다. 커널은 누가 듣는지 모른다.
 * ⚠ 듣는 쪽이 던지거나 실패해도 실행하기는 이어진다. 실패는 로그로만 남는다.
 * ⚠ `globalThis` 에 둔다. `next dev` 가 모듈을 다시 읽어도 걸어 둔 갈고리를 잃지 않는다.
 */
export type OutboundListener = (event: OutboundEvent) => void | Promise<void>;

const holder = globalThis as typeof globalThis & { osPlaygroundOutbound?: Set<OutboundListener> };

const listeners = (): Set<OutboundListener> =>
{
    holder.osPlaygroundOutbound ??= new Set();

    return holder.osPlaygroundOutbound;
};

/** 고용한 에이전트 이벤트를 듣는다. 돌려준 함수로 그만 듣는다 */
export const onDeploymentEvent = (listener: OutboundListener): (() => void) =>
{
    listeners().add(listener);

    return () => listeners().delete(listener);
};

export const publish = (event: OutboundEvent): void =>
{
    for (const listener of listeners())
    {
        try
        {
            void Promise.resolve(listener(event)).catch((error: unknown) => console.error(`[kernel] 고용한 에이전트 이벤트를 듣는 쪽이 실패했어요(${event.data.type})`, error));
        }
        catch (error)
        {
            console.error(`[kernel] 고용한 에이전트 이벤트를 듣는 쪽이 실패했어요(${event.data.type})`, error);
        }
    }
};
