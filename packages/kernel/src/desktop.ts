import { randomBytes } from "node:crypto";

import { seatOf, seesSeat } from "./access";
import { VIEWER_LIFETIME_MS } from "./browser";
import { personOf, type KernelConfig } from "./config";
import { sessionRunner } from "./runner";
import { viewerHash } from "./runner/browser-gate";
import { seatKey } from "./runner/host";
import { runnerHost, type RunnerHost } from "./runner/select";
import { seatComputer } from "./turn-real";

/**
 * 자리의 데스크톱 화면 열기(2026-11-23). 세션을 볼 수 있는 사람에게 그 세션의 자리(고용한 에이전트 × 자리)의 VNC 주소와 보기 키를 낸다.
 *
 * ⚠ **누가 보는지는 세션의 판정 그대로다**(`seesSeat`, 브라우저와 같다). 볼 수 없으면 없는 것으로 답한다(부재).
 * ⚠ **누르는 사람은 그 세션의 실행 주체 한 명이다**(`sessionRunner`, 사람의 결정: 보는 사람은 보기만, 보안 리뷰 2026-11-23). 프로젝트는 만든 사람,
 *    사람이 연 세션은 연 사람이고, 실행 주체가 없는 세션은 아무도 누르지 못한다. 화면에는 터미널이 있어 누르는 사람은 그 자리의 셸을 얻는다.
 *    키에 조작할 수 있는지를 실어 문지기가 입력을 거르고 보기만 하는 키는 보기 전용 VNC 에 잇는다
 *    (`runner/rfb-filter.ts`). 창에는 그 값을 함께 돌려줘 noVNC 를 보기만 하는 모드로 띄운다.
 * ⚠ **키는 사람마다 · 열 때마다 새로 낸다**(24바이트 난수, 15분). 샌드박스에는 해시와 만료만 간다. 키는 데스크톱 자리에 묶여 브라우저를 열지 못한다.
 * ⚠ 데스크톱이 없는 어댑터(로컬)에서는 `unavailable` 이다.
 */
export type DesktopOpening =
    | { readonly kind: "ready"; readonly url: string; readonly token: string; readonly expiresAt: number; readonly control: boolean }
    | { readonly kind: "unavailable"; readonly reason: string }
    | { readonly kind: "failed"; readonly reason: string }
    | { readonly kind: "missing" };

export const DESKTOP_UNAVAILABLE_REASON = "이 컴퓨터에서는 데스크톱을 볼 수 없어요.";

/** 이 서버의 어댑터에 데스크톱 화면이 있는지. 없으면 창은 머리의 「데스크톱」 단추를 세우지 않는다 */
export const desktopAvailable = (config: KernelConfig, host: RunnerHost = runnerHost(config)): boolean => host.desktop !== undefined;

export const openSessionDesktop = async (sessionId: string, config: KernelConfig, options: { readonly host?: RunnerHost; readonly now?: Date } = {}): Promise<DesktopOpening> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);

    if (record === undefined)
    {
        return { kind: "missing" };
    }

    const seat = await seatOf(record, config);

    if (!await seesSeat(seat, config))
    {
        return { kind: "missing" };
    }

    const host = options.host ?? runnerHost(config);

    if (host.desktop === undefined)
    {
        return { kind: "unavailable", reason: DESKTOP_UNAVAILABLE_REASON };
    }

    const runner = await sessionRunner(record, undefined, config);
    const caller = personOf(config)?.userId;
    const control = runner.kind === "person" && caller !== undefined && runner.userId === caller;
    const now = (options.now ?? new Date()).getTime();
    const token = randomBytes(24).toString("base64url");
    const expiresAt = now + VIEWER_LIFETIME_MS;
    const instance = record.instanceId === undefined ? undefined : await config.store.getAgentInstance(config.tenantId, record.instanceId);
    const computer = await seatComputer(instance, config).catch((error: unknown) =>
    {
        console.error(`[kernel] 자리의 컴퓨터 규격을 읽지 못했어요(${sessionId})`, error);

        return undefined;
    });
    const opened = await host.desktop.open(
        // ⚠ 자리는 세션 머리에 적힌 것이 먼저다. 실행기가 일하는 샌드박스와 같은 자리여야 같은 화면이다
        { key: record.header.seat ?? seatKey(record.id, record.instanceId, seat), ...(computer === undefined ? {} : { computer }) },
        { viewer: { hash: viewerHash(token), expiresAt, control }, now },
    );

    return opened.kind === "ready" ? { kind: "ready", url: opened.url, token, expiresAt, control } : opened;
};
