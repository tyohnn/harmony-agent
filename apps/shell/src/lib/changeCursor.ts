import { touches, type TenantEvent } from "@os-playground/agents";

/**
 * 「바뀌었다」 신호 흐름(SSE)이 조직의 로그를 커서로 따라가는 판정(2026-11-19). 흐름의 창구(`app/api/_lib/changeStream.ts`)가 쓰고, 여기서는 순수 함수만 둔다.
 *
 * - 처음 붙으면 커서는 지금 머리다. 화면이 그린 값과 지금 값 사이의 쓰기는 붙자마자 한 번 견주는 지문이 잡는다.
 * - 다시 붙으면(`Last-Event-ID`) 그 번호 뒤를 읽어 제 토픽이 있으면 곧바로 지문을 다시 짓는다. 다시 붙는 사이의 쓰기를 놓치지 않는다.
 *   다만 그 번호가 머리보다 한 쪽(`LOG_PAGE`)보다 더 뒤처졌거나 머리보다 앞서 있으면 로그를 읽지 않고 다시 맞춘다(`resumeStep`). 일부러 옛 번호를 보내
 *   흐름마다 로그 전체를 읽히지 못하게 한다.
 * - 버스의 알림이 오거나 15초 ping 때마다 커서 뒤를 읽어 제 토픽과 겹치는 이벤트가 있을 때만 지문을 다시 짓는다. 알림을 잃어도 ping 이 잡는다.
 * - 「다시 맞추기(reset)」를 받으면 지문을 다시 짓고 커서를 머리로 옮긴다.
 *
 * ⚠ 지문은 남긴다. 겹치는 이벤트가 있어도 들어온 사람에게 보이는 값이 같으면(볼 수 없게 된 채널의 404 지문, 보이지 않는 줄이 바뀐 것) 화면에 알리지 않는다.
 */
export interface LogRead
{
    readonly events: ReadonlyArray<TenantEvent>;
    readonly head: number;
    readonly reset: boolean;
    /** 읽기가 지나간 마지막 번호. 이 코드가 모르는 종류만 있는 쪽도 이 번호로 지나간다 */
    readonly through: number;
}

export interface CursorStep
{
    /** 다음에 읽을 커서 */
    readonly cursor: number;
    /** 지문을 다시 지을지 */
    readonly rebuild: boolean;
    /** 한도만큼 읽어 뒤에 더 있을 수 있다. 같은 자리에서 한 번 더 읽는다 */
    readonly more: boolean;
}

/** 한 번에 읽는 이벤트의 수 */
export const LOG_PAGE = 200;

/** 브라우저가 다시 붙으며 실어 온 `Last-Event-ID`. 0 이상의 정수가 아니면 처음 붙은 것으로 본다 */
export const resumedCursor = (lastEventId: string | null): number | undefined =>
{
    if (lastEventId === null || !/^\d{1,15}$/.test(lastEventId.trim()))
    {
        return undefined;
    }

    return Number(lastEventId.trim());
};

/**
 * 다시 붙은 커서를 그대로 따라갈지. 머리보다 한 쪽(`limit`)보다 더 뒤처졌거나 머리보다 앞서 있으면 「다시 맞추기」처럼 지문을 한 번 견주고 커서를 머리로 옮긴다.
 * 따라가도 되면 `undefined` 다.
 */
export const resumeStep = (resumed: number, head: number, limit: number = LOG_PAGE): CursorStep | undefined =>
    head - resumed > limit || resumed > head ? { cursor: head, rebuild: true, more: false } : undefined;

/** 커서 뒤를 한 번 읽은 결과로 다음 걸음을 정한다 */
export const stepOf = (cursor: number, read: LogRead, topics: ReadonlySet<string>, limit: number = LOG_PAGE): CursorStep =>
{
    if (read.reset)
    {
        return { cursor: read.head, rebuild: true, more: false };
    }

    const through = Math.max(cursor, read.through);

    return { cursor: through, rebuild: read.events.some((event) => touches(event, topics)), more: through - cursor >= limit };
};

/** 흐름이 보내는 줄. `id:` 는 로그 번호라 브라우저가 다시 붙을 때 `Last-Event-ID` 로 싣는다. 값이 없으면 커서만 알린다(브라우저에는 사건이 서지 않는다) */
export const streamLine = (cursor: number, data?: string): string => (data === undefined ? `: ping\nid: ${cursor}\n\n` : `id: ${cursor}\ndata: ${data}\n\n`);
