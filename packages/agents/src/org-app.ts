import { validAppId, type AppInstallation } from "@os-playground/apps";

import type { Principal } from "./identity";

/**
 * 조직 앱(2026-11-16, `docs/decisions/2026-11-16-설치하는-단위는-앱-하나이고-조직이-만든-스킬은-조직-앱에-든다.md`).
 * 조직이 만들고 조직이 고치는 앱이다. 스킬을 담고, 커넥터를 하나까지 잇는다.
 *
 * ⚠ **조직 앱은 설치 표의 한 줄이다**(출처 `org`). 커넥터를 잇기 전에는 매니페스트에 서버가 없어 MCP 의 길(`decodeManifest` 를 지난 `AppManifest`)에 서지 않고,
 *    이으면 같은 줄의 매니페스트에 서버가 서서 연결 · 금고 · 도구 이름(`mcp__<앱 번호>__<도구>`)이 그 번호를 쓴다. 그래서 번호는 앱 번호의 규칙(`validAppId`)을
 *    지나야 하고, 그 조직의 설치한 앱과 겹치지 않아야 한다.
 * ⚠ **편집 권한은 종류가 아니라 소유로 가른다.** 조직 앱의 스킬은 그 조직의 구성원이 고치고, 스토어 · 커넥터 · 붙여 넣은 앱의 스킬은 앱 개발자의 것이라 아무도 고치지 못한다.
 * ⚠ 조직 앱은 삭제하지 않고 보관만 한다. 보관해도 번호는 쓰인 것으로 본다(옛 독립 스킬의 이름과 같은 규칙이다).
 */
export interface OrgApp
{
    readonly tenantId: string;
    /** 앱 번호. 조직 안에서 하나이고 바꾸지 않는다 */
    readonly id: string;
    /** 사람이 보는 이름. 한글도 된다 */
    readonly name: string;
    readonly createdBy: string;
    readonly createdAt: string;
    readonly archived: boolean;
}

export type NewOrgApp = Pick<OrgApp, "id" | "name" | "createdBy" | "createdAt">;

/** 설치 한 줄을 조직 앱으로 읽는다. 출처가 `org` 가 아니면 `undefined` 다 */
export const orgAppOf = (installation: AppInstallation): OrgApp | undefined =>
    installation.source?.kind !== "org"
        ? undefined
        : {
            tenantId: installation.tenantId,
            id: installation.manifest.id,
            name: installation.manifest.name,
            createdBy: installation.source.createdBy,
            createdAt: installation.installedAt,
            archived: installation.source.archived === true,
        };

/** 조직 앱 이름의 상한(글자 수) */
export const ORG_APP_NAME_LIMIT = 40;

/**
 * 조직 앱의 이름. 앞뒤 빈칸을 걷고, 비었거나 상한을 넘거나 제어 · 서식 문자나 꺾쇠가 들면 `undefined` 다.
 *
 * ⚠ 이름은 다른 구성원의 화면과 모델 입력(켜기 목록)에 실린다. 줄바꿈과 꺾쇠로 프레임을 닫지 못하게 받을 때 거른다(연결 이름의 `readConnectionLabel` 과 같은 까닭).
 */
export const orgAppName = (raw: string): string | undefined =>
{
    const name = raw.trim();

    return name === "" || [...name].length > ORG_APP_NAME_LIMIT || /[\p{Cc}\p{Cf}<>]/u.test(name) ? undefined : name;
};

/** 앱 번호의 상한. `validAppId` 와 짝이다 */
const APP_ID_LIMIT = 40;

/** 꼬리의 길이. 앞의 것이 쓰였으면 다음 것으로 다시 짓는다(`SLUG_TAILS` 와 같은 꼴) */
const TAILS: ReadonlyArray<number> = [4, 6, 8, 12, 32];

/** 이름에서 영문 소문자 · 숫자만 남기고 그 사이를 하이픈 하나로 잇는다 */
const asciiBase = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

const clip = (base: string, limit: number): string => base.slice(0, limit).replace(/-+$/, "");

/**
 * 조직 앱의 번호. 이름이 앱 번호로 쓰이면 그대로이고, 숫자로 시작하면 `app-` 을 붙이며, 남는 글자가 없으면(한글 이름) `app` 에 꼬리를 붙인다.
 * 쓰였으면 `seed`(스킬 · 앱의 번호)에서 지은 꼬리를 붙이고, 그것도 쓰였으면 꼬리를 늘린다.
 *
 * ⚠ 같은 입력이면 늘 같은 번호다. 파일 DB 는 열 때마다 옛 독립 스킬을 옮기므로(`withOrgApps`) 열 때마다 같아야 한다.
 */
export const orgAppIdFor = (name: string, seed: string, taken: Iterable<string>): string =>
{
    const used = new Set(taken);
    const ascii = asciiBase(name);
    const base = ascii.length < 2 ? "app" : /^[a-z]/.test(ascii) ? clip(ascii, APP_ID_LIMIT) : clip(`app-${ascii}`, APP_ID_LIMIT);
    const hex = seed.toLowerCase().replace(/[^0-9a-z]/g, "");
    const tailed = TAILS.map((tail) => `${clip(base, APP_ID_LIMIT - 1 - Math.min(tail, hex.length))}-${hex.slice(0, tail)}`);
    // ⚠ 이름에서 남는 글자가 없으면 바탕만으로는 서지 않는다(모든 한글 이름이 `app` 하나로 모인다)
    const candidates = [...(ascii.length < 2 || hex === "" ? [] : [base]), ...(hex === "" ? [base] : tailed)];

    return candidates.find((id) => validAppId(id) && !used.has(id)) ?? candidates.at(-1) ?? base;
};

/** 스킬을 고치려는 앱. 조직 앱이거나, 그 밖에 설치한 앱(스토어 · 커넥터 · 붙여 넣은 앱)이다 */
export type SkillOwner =
    | { readonly kind: "org"; readonly app: OrgApp; readonly connected: boolean }
    | { readonly kind: "installed" };

/**
 * 그 앱의 스킬을 사람이 고칠 수 있는가. 조직 앱이고 보관하지 않았으며 사람이 들어온 길일 때만이다.
 *
 * ⚠ 커넥터를 이은 조직 앱(`connected`)은 조직 소유자만 고친다. 소유자가 이은 커넥터의 도구와 구성원의 지시문이 같은 앱 이름으로 실리지 않게 한다(보안 리뷰 2026-11-17).
 */
export const canEditAppSkills = (owner: SkillOwner, principal: Principal): boolean =>
    owner.kind === "org" && !owner.app.archived && principal.kind === "person" && (!owner.connected || principal.role === "owner");

export type AttachVerdict = "ok" | "not-owner" | "archived" | "already-attached";

/**
 * 조직 앱에 커넥터를 이을 수 있는가. `attached` 는 같은 앱 번호로 설치한 줄이 이미 있는지다.
 *
 * ⚠ 소유자가 아니면 다른 사정을 말하지 않고 `not-owner` 다.
 */
export const attachConnectorVerdict = (app: OrgApp, attached: boolean, principal: Principal): AttachVerdict =>
{
    if (principal.kind !== "person" || principal.role !== "owner")
    {
        return "not-owner";
    }

    if (app.archived)
    {
        return "archived";
    }

    return attached ? "already-attached" : "ok";
};

/** 옛 독립 스킬이 SDK 에 실리던 플러그인의 이름이다(`org:<이름>`) */
export const LEGACY_SKILL_PLUGIN = "org";

/**
 * 옛 이름 `org:<이름>` 을 옮긴 조직 앱의 `<앱 번호>:<이름>` 으로 읽는 함수. 옮긴 스킬이 아니거나 다른 꼴이면 그대로 돌려준다.
 * 정의의 스킬 필터와 자리마다 끈 줄에 남은 옛 이름이 쓴다.
 */
export const legacySkillRename = (moved: ReadonlyArray<{ readonly name: string; readonly appId: string }>): ((id: string) => string) =>
{
    const byName = new Map(moved.map((row) => [row.name, row.appId]));
    const prefix = `${LEGACY_SKILL_PLUGIN}:`;

    return (id) =>
    {
        const appId = id.startsWith(prefix) ? byName.get(id.slice(prefix.length)) : undefined;

        return appId === undefined ? id : `${appId}:${id.slice(prefix.length)}`;
    };
};
