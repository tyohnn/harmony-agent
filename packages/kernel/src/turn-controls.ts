import type { KernelConfig } from "./config";
import { interruptRemote } from "./durable";
import { contextOf, liveIn } from "./registry";
import { loggedAs } from "./failure";
import { controlsSession } from "./project-control";

/**
 * 실행되는 턴을 다루는 손잡이: 멈추기(`interruptSession`) · 백그라운드 작업 하나 멈추기(`stopTask`) · 대기열에서 제거하기(`unqueue`) · 지금 보내기
 * (`sendNow`). 턴을 열고 잇는 일은 `turns.ts` 가 한다.
 *
 * ⚠ 메모리의 세션은 번호로 찾을 때 늘 `liveIn` 을 지난다. 호출하는 조직의 세션이 아니면 없는 것으로 답한다.
 * ⚠ 손잡이는 모두 `controlsSession` 을 먼저 지난다. 다른 사람이 만든 프로젝트의 세션이면 `view-only` 다(2026-11-18, `project-control.ts`).
 */

/** 다른 사람이 만든 프로젝트의 세션이라 보기만 한다 */
export type ViewOnly = "view-only";
/** 실행되는 턴을 멈춘다. 실행되는 턴이 없으면 `false` */
export const interruptSession = async (id: string, config: KernelConfig): Promise<boolean | ViewOnly> =>
{
    if (!await controlsSession(id, config))
    {
        return "view-only";
    }

    const turn = (await liveIn(config, id))?.turn;

    // ⚠ 워크플로가 실행하는 턴은 이 서버의 메모리에 없다. DB 에 멈춤을 적어 닫는다(`durable.ts`)
    if (turn === undefined)
    {
        return interruptRemote(id, config);
    }

    await turn.interrupt();

    return true;
};

/** SDK 가 작업을 멈추라는 요청에 답하기를 이만큼 기다린다 */
const STOP_TIMEOUT_MS = 5000;

/**
 * 실행되는 턴의 백그라운드 작업 하나를 멈춘다. `taskId` 는 사이드 패널 줄의 번호(SDK 의 작업 번호, 또는 그 작업을 띄운 도구 호출의 번호)다.
 * 멈추라는 요청을 SDK 가 받아들이면 `true` 이고, 작업은 SDK 가 목록에서 빼면 사이드 패널에서 끝난다.
 *
 * ⚠ **`false` 인 때는 넷이다.** 세션이 없거나 실행되는 턴이 없을 때, 턴이 재생이라 SDK 의 흐름이 없을 때, 그 턴이 모르는(이미
 *    끝난) 작업일 때, SDK 가 거절하거나 5초 안에 답하지 않을 때다. SDK 는 입력이 닫힌 뒤의 요청을 말없이 버려서 답이 영영 오지
 *    않으므로 기다림에 끝을 둔다.
 */
export const stopTask = async (id: string, taskId: string, config: KernelConfig): Promise<boolean | ViewOnly> =>
{
    if (!await controlsSession(id, config))
    {
        return "view-only";
    }

    const stop = (await liveIn(config, id))?.turn?.stopTask;

    if (stop === undefined)
    {
        return false;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<boolean>((resolve) =>
    {
        timer = setTimeout(() => resolve(false), STOP_TIMEOUT_MS);
    });

    try
    {
        return await Promise.race([stop(taskId).catch(loggedAs(`작업을 멈추지 못했어요(${taskId})`, false)), timeout]);
    }
    finally
    {
        clearTimeout(timer);
    }
};

/** 대기열에서 말을 뺀다 */
export const unqueue = async (id: string, queueId: string, config: KernelConfig): Promise<boolean | ViewOnly> =>
{
    if (!await controlsSession(id, config))
    {
        return "view-only";
    }

    const session = await liveIn(config, id);
    const index = session?.queue.findIndex((item) => item.queueId === queueId) ?? -1;

    if (session === undefined || index === -1)
    {
        return false;
    }

    session.queue.splice(index, 1);
    contextOf(session, "", new AbortController().signal).emit({ kind: "user.unqueued", queueId });

    return true;
};

/** 대기열의 말을 맨 앞으로 옮기고 실행되는 턴을 멈춰 바로 보낸다 */
export const sendNow = async (id: string, queueId: string, config: KernelConfig): Promise<boolean | ViewOnly> =>
{
    if (!await controlsSession(id, config))
    {
        return "view-only";
    }

    const session = await liveIn(config, id);
    const index = session?.queue.findIndex((item) => item.queueId === queueId) ?? -1;

    if (session === undefined || index === -1)
    {
        return false;
    }

    const [item] = session.queue.splice(index, 1);

    if (item !== undefined)
    {
        session.queue.unshift(item);
    }

    await interruptSession(id, config);

    return true;
};
