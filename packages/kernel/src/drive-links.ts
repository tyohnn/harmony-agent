import { chooseOpener, isLinkFile, linkPreferenceKey, mediaPreferenceKey, personHolder, readLink, templateOf, type DriveLink, type LinkOpener, type WidgetFlavor } from "@os-playground/apps";
import type { SpaceScope } from "@os-playground/agents";

import { appToolList, getApp, type AppFailure } from "./apps";
import { personOf, type KernelConfig } from "./config";
import { readDriveFile, type DriveCaller } from "./drive";
import { fileOpeners, linkOpeners } from "./drive-link-openers";
import { signedDriveUrl } from "./drive-signed";
import { callWidgetTool } from "./widget-calls";

/**
 * 드라이브의 링크를 연다(2026-11-06, `docs/decisions/2026-11-06-드라이브의-링크는-앱의-화면으로-열고-앱이-없으면-창-안에서-연다.md`).
 * 구글 드라이브의 「연결 앱으로 열기」와 바로가기를 합친 것이다.
 *
 * ⚠ **링크 파일을 읽는 판정은 드라이브 그대로다.** `readDriveFile`(그 안의 `fileAccess`)을 지나 읽지 못하는 링크는 없는 것으로 답한다.
 * ⚠ **열 수 있는 앱은 열 때마다 셈한다.** 설치한 앱 가운데 지금 「드라이브 링크 열기」(`drive.open`)를 가진 앱의 `opens` 가 주소에 맞아야 한다
 *    (`withGrants` · 도메인의 `linkOpenersFor`). 동의를 거두면 다음 열기부터 그 앱은 빠지고, 기억한 앱이 빠졌으면 다시 선택하게 한다.
 * ⚠ **여는 사람의 자격으로 연다.** 드라이브에서 여는 것은 사람이라 그 사람의 금고 줄(`person:<번호>`)만 담고, 채널 · 조직 공개 줄로 내려가지 않는다
 *    (`credentialHolderOnly`). 그 사람이 연결하지 않은 지켜지는 앱이면 `connect` 로 답한다.
 * ⚠ 「항상 이 앱으로 열기」는 사람 × 호스트로 DB 에 한 줄이다. 기억은 사람이 선택할 때만 적고, 「다른 앱으로 열기」(`ask`)가 삭제한다.
 * ⚠ 앱이 없는 링크는 서버가 긁어 오지 않는다(`none`). 셸이 샌드박스 iframe 과 「새 탭으로 열기」로 연다.
 * ⚠ **링크가 아닌 파일도 같은 경로로 연다**(2026-11-06). 열 수 있는 앱은 `opens` 의 `mediaTypes` 가 파일의 형식에 맞는 앱이고, 앱의 도구에는
 *    `{ url, name, mediaType }` 을 넘긴다. `url` 은 여는 사람이 드라이브 판정을 지난 그 버전 하나의 5분짜리 다운로드하기 주소(불투명한 토큰)다(`drive-signed.ts`).
 *    기억의 키는 사람 × 형식이다(`mediaPreferenceKey`). 앱이 없으면 `none` 이고 셸이 미리 보기로 둔다. 이때 `link.url` 은 파일의 경로, `link.title` 은 이름이다.
 */
export interface LinkWidget
{
    readonly appId: string;
    readonly tool: string;
    readonly resourceUri: string;
    readonly flavor: WidgetFlavor;
    /** 링크는 `{ url }`, 파일은 서명한 다운로드하기 주소와 이름 · 형식을 더한다 */
    readonly input: { readonly url: string; readonly name?: string; readonly mediaType?: string };
    readonly result: unknown;
    readonly toolMeta?: unknown;
}

export type LinkOpening =
    | { readonly kind: "missing" }
    | { readonly kind: "invalid"; readonly reason: string }
    | { readonly kind: "none"; readonly link: DriveLink }
    | { readonly kind: "choose"; readonly link: DriveLink; readonly openers: ReadonlyArray<LinkOpener> }
    /** 그 사람이 연결하지 않았거나 다시 연결해야 하는 지켜지는 앱 */
    | { readonly kind: "connect"; readonly link: DriveLink; readonly opener: LinkOpener }
    | { readonly kind: "failed"; readonly link: DriveLink; readonly opener: LinkOpener; readonly reason: AppFailure | "no-widget" | "not-read-only" }
    | { readonly kind: "opened"; readonly link: DriveLink; readonly opener: LinkOpener; readonly remembered: boolean; readonly widget: LinkWidget };

/** 사람이 선택한 것. `appId` 로 선택하고 `remember` 면 기억하며, `ask` 면 기억을 삭제하고 다시 선택하게 한다 */
export interface LinkChoice
{
    readonly appId?: string;
    readonly remember?: boolean;
    readonly ask?: boolean;
}

/** 링크를 여는 호출. 그 사람의 줄만 담는다 */
export const linkOpenerConfig = (config: KernelConfig): KernelConfig =>
{
    const person = personOf(config);

    return person === undefined ? config : { ...config, credentialHolder: personHolder(person.userId), credentialHolderOnly: true };
};

/** 드라이브의 파일 하나를 링크로 읽는다. 읽지 못하면 `missing`, 링크가 아니면 `invalid` 다 */
export const readDriveLink = async (scope: SpaceScope, path: string, by: DriveCaller, config: KernelConfig): Promise<{ readonly ok: true; readonly link: DriveLink } | Extract<LinkOpening, { readonly kind: "missing" | "invalid" }>> =>
{
    const file = await readDriveFile(scope, path, by, config);

    if (file === undefined)
    {
        return { kind: "missing" };
    }

    if (!isLinkFile(file.path, file.mediaType) || file.content === null)
    {
        return { kind: "invalid", reason: "링크 파일이 아니에요." };
    }

    const read = readLink(file.content);

    return read.ok ? { ok: true, link: read.link } : { kind: "invalid", reason: read.reason };
};

const AUTH: ReadonlyArray<AppFailure> = ["auth-required", "needs-reconnect", "insufficient-scope"];

/** 선택한 앱의 도구를 `{ url }`(파일이면 `{ url, name, mediaType }`)로 호출해 화면을 세운다. 그 사람의 줄로 도구 목록을 읽고 호출한다 */
const openWith = async (link: DriveLink, opener: LinkOpener, remembered: boolean, input: LinkWidget["input"], config: KernelConfig): Promise<LinkOpening> =>
{
    const app = await getApp(opener.appId, config);
    const scoped = linkOpenerConfig(config);
    const listed = app === undefined ? { ok: false as const, reason: "missing-app" as const } : await appToolList(app, scoped);

    if (!listed.ok)
    {
        return AUTH.includes(listed.reason) ? { kind: "connect", link, opener } : { kind: "failed", link, opener, reason: listed.reason };
    }

    const tool = listed.value.find((each) => each.name === opener.tool);
    const template = tool === undefined ? undefined : templateOf(tool.meta);

    if (tool === undefined || template === undefined)
    {
        return { kind: "failed", link, opener, reason: tool === undefined ? "not-found" : "no-widget" };
    }

    // ⚠ 링크를 여는 도구는 읽기 전용이어야 호출한다(보안 리뷰 2026-11-06). 링크 파일은 에이전트와 앱도 쓰므로, 누가 써 둔 링크를 누르는 순간 연 사람의
    //    자격으로 쓰는 도구가 실행되면 안 된다. 앱이 적은 힌트라 앱 서버를 믿는 범위의 막기다
    if (tool.annotations?.readOnlyHint !== true)
    {
        return { kind: "failed", link, opener, reason: "not-read-only" };
    }

    const called = await callWidgetTool(opener.appId, opener.tool, input, {}, scoped);

    if (!called.ok)
    {
        return AUTH.includes(called.reason) ? { kind: "connect", link, opener } : { kind: "failed", link, opener, reason: called.reason };
    }

    return {
        kind: "opened",
        link,
        opener,
        remembered,
        widget: { appId: opener.appId, tool: opener.tool, resourceUri: template.uri, flavor: template.flavor, input, result: called.value, ...(tool.meta === undefined ? {} : { toolMeta: tool.meta }) },
    };
};

/** 열 것 하나. 링크든 파일이든 같은 길(앱 선택하기 → 기억 → 도구 호출하기)을 지나도록 모양을 맞춘다 */
interface Subject
{
    readonly ok: true;
    readonly link: DriveLink;
    /** 「항상 이 앱으로 열기」의 키 */
    readonly key: string;
    /** 파일의 형식. 링크면 없다 */
    readonly media?: string;
    /** 도구에 넘길 넣은 값. 파일은 선택한 뒤에야 다운로드하기 주소를 짓는다 */
    readonly input: (appId: string) => Promise<LinkWidget["input"]>;
}

const linkSubject = (content: string | null): Subject | Extract<LinkOpening, { readonly kind: "invalid" }> =>
{
    const read = content === null ? undefined : readLink(content);

    if (read === undefined || !read.ok)
    {
        return { kind: "invalid", reason: read?.reason ?? "링크 파일이 아니에요." };
    }

    return { ok: true, link: read.link, key: linkPreferenceKey(read.link.url), input: async () => ({ url: read.link.url }) };
};

const fileSubject = (file: { readonly spaceId: string; readonly path: string; readonly version: number; readonly mediaType: string }, now: Date, config: KernelConfig): Subject =>
{
    // ⚠ 앱 도구와 화면에 가는 이름이라 제어 문자와 방향을 바꾸는 문자를 제거한다(보안 리뷰 2026-11-06)
    const name = (file.path.split("/").at(-1) ?? file.path).replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");

    return {
        ok: true,
        link: { url: file.path, title: name },
        key: mediaPreferenceKey(file.mediaType),
        media: file.mediaType,
        input: async (appId) => ({ url: await signedDriveUrl({ appId, spaceId: file.spaceId, path: file.path, version: file.version }, config, now.getTime()), name, mediaType: file.mediaType }),
    };
};

/**
 * 사람이 드라이브에서 링크 하나나 파일 하나를 연다. 앱이 없으면 `none`, 여럿이고 기억이 없으면 `choose`, 그 밖에는 그 앱의 화면(`opened`)이다.
 * 사람 없는 호출(시스템)은 열지 않는다(`missing`).
 */
export const openDriveLink = async (scope: SpaceScope, path: string, choice: LinkChoice, config: KernelConfig, now: Date = new Date()): Promise<LinkOpening> =>
{
    const person = personOf(config);

    if (person === undefined)
    {
        return { kind: "missing" };
    }

    const file = await readDriveFile(scope, path, { type: "user_actor", userId: person.userId }, config);

    if (file === undefined)
    {
        return { kind: "missing" };
    }

    // ⚠ 링크 파일은 주소를, 그 밖의 파일은 형식을 연다. 판정(`readDriveFile`)은 둘 다 위에서 한 번 지났다
    const subject = isLinkFile(file.path, file.mediaType) ? linkSubject(file.content) : fileSubject(file, now, config);

    if (!("ok" in subject))
    {
        return subject;
    }

    const { link, key, input } = subject;
    const openers = await (subject.media === undefined ? linkOpeners(link.url, config) : fileOpeners(subject.media, config));

    if (choice.ask === true)
    {
        await config.store.deleteLinkPreference(config.tenantId, person.userId, key);

        return openers.length === 0 ? { kind: "none", link } : { kind: "choose", link, openers };
    }

    const picked = choice.appId === undefined ? undefined : openers.find((opener) => opener.appId === choice.appId);

    if (picked !== undefined)
    {
        if (choice.remember === true)
        {
            await config.store.saveLinkPreference(config.tenantId, { userId: person.userId, key, appId: picked.appId, now: now.toISOString() });
        }

        return openWith(link, picked, choice.remember === true, await input(picked.appId), config);
    }

    const remembered = await config.store.getLinkPreference(config.tenantId, person.userId, key);
    const chosen = chooseOpener(openers, remembered?.appId);

    switch (chosen.kind)
    {
        case "none":
            return { kind: "none", link };
        case "choose":
            return { kind: "choose", link, openers: chosen.openers };
        case "open":
            return openWith(link, chosen.opener, chosen.remembered, await input(chosen.opener.appId), config);
    }
};
