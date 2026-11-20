import { randomBytes } from "node:crypto";

import { checkLink } from "@os-playground/apps";

import { seatOf, seesSeat } from "./access";
import type { KernelConfig } from "./config";
import { viewerHash } from "./runner/browser-gate";
import { isTabId, seatKey, type BrowserAction } from "./runner/host";
import { runnerHost, type RunnerHost } from "./runner/select";
import { seatComputer } from "./turn-real";

/**
 * 자리의 브라우저 열기(13b). 세션을 볼 수 있는 사람에게 그 세션의 자리(고용한 에이전트 × 자리)의 브라우저 스트림 주소와 보기 키를 낸다
 * (`docs/decisions/2026-11-08-원격-브라우저는-자리의-샌드박스에서-agent-browser-로-띄우고-창은-그-스트림을-비춘다.md`).
 *
 * ⚠ **누가 볼 수 있는지는 세션의 판정 그대로다**(`seesSeat`). 채널의 세션은 그 채널을 보는 사람, DM 은 연 사람이다. 볼 수 없으면 없는 것으로 답한다(부재).
 *    브라우저는 자리의 것이라, 같은 자리의 다른 세션(채널 세션과 그 스레드)을 보는 사람은 같은 브라우저를 본다.
 * ⚠ **키는 사람마다 · 열 때마다 새로 낸다**(24바이트 난수, 15분). 샌드박스에는 해시와 만료만 간다(`runner/browser-gate.ts`). 키 원문은 이 답에만 있고
 *    DB 에 적지 않는다.
 * ⚠ 브라우저가 없는 어댑터(로컬의 자식 프로세스)에서는 `unavailable` 이다. 창은 그 이유를 사이드 패널에 보인다.
 * ⚠ 열고 나서 갈 주소는 드라이브의 링크와 같은 규칙(도메인의 `checkLink`: http · https 만, 아이디 · 비밀번호 없이, 2048자까지)으로 받는다.
 */
export const VIEWER_LIFETIME_MS = 15 * 60 * 1000;

export type BrowserOpening =
    | { readonly kind: "ready"; readonly url: string; readonly token: string; readonly expiresAt: number }
    | { readonly kind: "unavailable"; readonly reason: string }
    | { readonly kind: "failed"; readonly reason: string }
    | { readonly kind: "invalid"; readonly reason: string }
    | { readonly kind: "missing" };

export interface BrowserChoice
{
    /** 열고 나서 바로 갈 주소 */
    readonly navigate?: string;
    /** 열고 나서 할 일(뒤로 · 앞으로 · 탭). 새 탭의 주소는 `navigate` 와 같은 규칙으로, 탭 번호는 `t1` 꼴만 받는다 */
    readonly action?: BrowserAction;
}

const INVALID_TAB = "탭을 찾지 못했어요.";

/** 사이드 패널이 시킨 일을 선택한다. 주소는 `checkLink` 가 고친 모양으로 옮기고, 맞지 않으면 이유를 준다 */
const checkedAction = (action: BrowserAction): { readonly ok: true; readonly action: BrowserAction } | { readonly ok: false; readonly reason: string } =>
{
    switch (action.kind)
    {
        case "tab-select":
        case "tab-close":
            return isTabId(action.tabId) ? { ok: true, action } : { ok: false, reason: INVALID_TAB };
        case "tab-new":
        {
            if (action.url === undefined)
            {
                return { ok: true, action };
            }

            const link = checkLink({ url: action.url });

            return link.ok ? { ok: true, action: { kind: "tab-new", url: link.link.url } } : { ok: false, reason: link.reason };
        }
        default:
            return { ok: true, action };
    }
};

export const UNAVAILABLE_REASON = "이 컴퓨터에서는 브라우저를 쓸 수 없어요.";

const viewerToken = (): string => randomBytes(24).toString("base64url");

/** 이 서버의 어댑터에 브라우저가 있는지. 없으면 창은 머리의 「브라우저」 단추를 세우지 않는다 */
export const browserAvailable = (config: KernelConfig, host: RunnerHost = runnerHost(config)): boolean => host.browser !== undefined;

export const openSessionBrowser = async (sessionId: string, choice: BrowserChoice, config: KernelConfig, options: { readonly host?: RunnerHost; readonly now?: Date } = {}): Promise<BrowserOpening> =>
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

    const link = choice.navigate === undefined ? undefined : checkLink({ url: choice.navigate });

    if (link !== undefined && !link.ok)
    {
        return { kind: "invalid", reason: link.reason };
    }

    const navigate = link?.ok === true ? link.link.url : undefined;
    const checked = choice.action === undefined ? undefined : checkedAction(choice.action);

    if (checked !== undefined && !checked.ok)
    {
        return { kind: "invalid", reason: checked.reason };
    }

    const action = checked?.action;

    const host = options.host ?? runnerHost(config);

    if (host.browser === undefined)
    {
        return { kind: "unavailable", reason: UNAVAILABLE_REASON };
    }

    const now = (options.now ?? new Date()).getTime();
    const token = viewerToken();
    const expiresAt = now + VIEWER_LIFETIME_MS;
    const instance = record.instanceId === undefined ? undefined : await config.store.getAgentInstance(config.tenantId, record.instanceId);
    const computer = await seatComputer(instance, config).catch((error: unknown) =>
    {
        console.error(`[kernel] 자리의 컴퓨터 규격을 읽지 못했어요(${sessionId})`, error);

        return undefined;
    });
    const opened = await host.browser.open(
        // ⚠ 자리는 세션 머리에 적힌 것이 먼저다(`registry.ts` 의 `placesOf` 와 같다). 실행기가 일하는 샌드박스와 같은 자리여야 같은 브라우저다
        { key: record.header.seat ?? seatKey(record.id, record.instanceId, seat), ...(computer === undefined ? {} : { computer }) },
        { viewer: { hash: viewerHash(token), expiresAt }, now, ...(navigate === undefined ? {} : { navigate }), ...(action === undefined ? {} : { action }) },
    );

    return opened.kind === "ready" ? { kind: "ready", url: opened.url, token, expiresAt } : opened;
};
