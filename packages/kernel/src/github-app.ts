import { createSign } from "node:crypto";

import { canManageGithub, githubAccountType, installStateHolds, managesGithubAccount, validInstallationId, type GithubAccountEvidence, type GithubInstallation } from "@os-playground/agents";
import { Option, Schema } from "effect";

import { type KernelConfig } from "./config";
import { openClaims, sealClaims, serverSecret } from "./signing";

/**
 * 조직의 깃허브 앱(2026-11-08). 조직이 깃허브에 우리 GitHub App 을 설치하며 에이전트가 쓸 저장소를 선택하고, 환경의 저장소 칸은 그 설치가 닿는 저장소에서만
 * 선택한다. 작업 폴더를 펼칠 때 서버가 설치 토큰으로 저장소를 받는다(`repository-seed.ts`).
 *
 * ⚠ **사람의 깃허브 권한을 비추지 않는다.** 설치한 순간 그 저장소는 이 조직의 것이고, 조직의 구성원은 에이전트를 통해 볼 수 있다. 숨기려면 채널
 *    범위(12b)로 한다(`docs/decisions/2026-11-08-환경의-저장소는-조직이-설치한-깃허브-앱에서-선택하고-좌표만-적는다.md`).
 * ⚠ **설치 토큰은 이 파일 밖으로 나가지 않는다.** 받는 쪽(`repository-seed.ts`)은 토큰으로 받은 바이트만 쓰고, 샌드박스 · 에이전트 셸 · git 의 원격
 *    주소에는 남기지 않는다. 토큰은 DB 에도 두지 않고 앱의 비밀 키로 그때그때 받으며, 프로세스 안에서 끝나기 1분 전까지만 다시 쓴다.
 * ⚠ **설치를 붙이는 콜백은 세 번 막는다.** (1) `state` 는 이 서버가 서명한 것이고 호출한 조직 · 사람 · 10분 안이어야 한다. (2) 호출한 사람이 조직 소유자여야
 *    한다. (3) 깃허브가 준 `code` 로 설치한 사람의 토큰을 받아, 그 사람이 그 설치에 닿는지 깃허브에 되묻는다. 남이 설치한 번호를 주소에 넣어 붙이지 못하게
 *    하려는 것이고, DB 도 번호를 조직 사이에 유일하게 지킨다(`taken`).
 * ⚠ 깃허브에서 설치를 풀면 웹훅(`installation.deleted`)이 온다. 사람 없는 길이라 서명(`X-Hub-Signature-256`)과 설치 번호가 조직을 정한다.
 * ⚠ 운영 변수가 하나라도 없으면 깃허브 앱은 꺼져 있다. 저장소 칸은 닫히고 작업 폴더는 지금처럼 선다. 주소(`KERNEL_GITHUB_API` · `KERNEL_GITHUB_WEB`)는
 *    시험이 가짜 깃허브를 세울 때만 바꾼다.
 */
export interface GithubAppConfig
{
    readonly appId: string;
    readonly privateKey: string;
    readonly slug: string;
    readonly clientId: string;
    readonly clientSecret: string;
    readonly webhookSecret: string;
    readonly api: string;
    readonly web: string;
}

export type GithubApp = { readonly kind: "off" } | { readonly kind: "on"; readonly app: GithubAppConfig };

/** 깃허브를 호출하는 자리. 시험은 가짜를 넣는다 */
export type GithubFetch = (url: string, init: { readonly method?: string; readonly headers: Readonly<Record<string, string>>; readonly body?: string }) => Promise<Response>;

export interface GithubDeps
{
    readonly fetch: GithubFetch;
    readonly now: () => Date;
}

export const defaultGithubDeps = (): GithubDeps => ({ fetch: (url, init) => fetch(url, init), now: () => new Date() });

const value = (env: NodeJS.ProcessEnv, name: string): string => (env[name] ?? "").trim();

/** 운영 변수로 깃허브 앱을 읽는다. 비밀 키의 `\n` 은 줄바꿈으로 되돌린다(Vercel 변수에 한 줄로 넣는 경우) */
export const githubApp = (env: NodeJS.ProcessEnv = process.env): GithubApp =>
{
    const app = {
        appId: value(env, "KERNEL_GITHUB_APP_ID"),
        privateKey: value(env, "KERNEL_GITHUB_APP_PRIVATE_KEY").replaceAll("\\n", "\n"),
        slug: value(env, "KERNEL_GITHUB_APP_SLUG"),
        clientId: value(env, "KERNEL_GITHUB_APP_CLIENT_ID"),
        clientSecret: value(env, "KERNEL_GITHUB_APP_CLIENT_SECRET"),
        webhookSecret: value(env, "KERNEL_GITHUB_APP_WEBHOOK_SECRET"),
        api: (value(env, "KERNEL_GITHUB_API") || "https://api.github.com").replace(/\/+$/, ""),
        web: (value(env, "KERNEL_GITHUB_WEB") || "https://github.com").replace(/\/+$/, ""),
    };
    const required = [app.appId, app.privateKey, app.slug, app.clientId, app.clientSecret, app.webhookSecret];

    return required.some((part) => part === "") ? { kind: "off" } : { kind: "on", app };
};

const base64url = (text: string | Buffer): string => Buffer.from(text).toString("base64url");

/** 앱 자신의 JWT(RS256, 10분 안). 깃허브의 시계와 어긋나도 받도록 1분 앞에서 시작한다 */
export const appJwt = (app: Pick<GithubAppConfig, "appId" | "privateKey">, now: Date): string =>
{
    const seconds = Math.floor(now.getTime() / 1000);
    const body = `${base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64url(JSON.stringify({ iat: seconds - 60, exp: seconds + 540, iss: app.appId }))}`;
    const signer = createSign("RSA-SHA256");

    signer.update(body);

    return `${body}.${signer.sign(app.privateKey).toString("base64url")}`;
};

/** 깃허브 API 를 호출하는 머리. 토큰은 설치 토큰이거나 앱 JWT 다 */
export const githubHeaders = (token: string): Record<string, string> => ({
    accept: "application/vnd.github+json",
    authorization: `Bearer ${token}`,
    "x-github-api-version": "2022-11-28",
    "user-agent": "os-playground",
});

const TokenReply = Schema.Struct({ token: Schema.String, expires_at: Schema.String });

const decodeToken = Schema.decodeUnknownOption(TokenReply);

const holder = globalThis as typeof globalThis & { osPlaygroundGithubTokens?: Map<number, { readonly token: string; readonly expiresAt: number }> };

/** 시험이 프로세스의 토큰 캐시를 비운다 */
export const forgetGithubTokens = (): void =>
{
    holder.osPlaygroundGithubTokens?.clear();
};

export type TokenResult = { readonly kind: "token"; readonly token: string } | { readonly kind: "uninstalled" } | { readonly kind: "failed"; readonly status: number };

/** 설치 토큰. 끝나기 1분 전까지 다시 쓴다. 깃허브가 설치를 모르면(404) `uninstalled` 다 */
export const installationToken = async (app: GithubAppConfig, installationId: number, deps: GithubDeps): Promise<TokenResult> =>
{
    holder.osPlaygroundGithubTokens ??= new Map();

    const cached = holder.osPlaygroundGithubTokens.get(installationId);
    const now = deps.now().getTime();

    if (cached !== undefined && cached.expiresAt - 60_000 > now)
    {
        return { kind: "token", token: cached.token };
    }

    const reply = await deps.fetch(`${app.api}/app/installations/${installationId}/access_tokens`, { method: "POST", headers: githubHeaders(appJwt(app, deps.now())) });

    if (reply.status === 404)
    {
        return { kind: "uninstalled" };
    }

    const decoded = reply.ok ? decodeToken(await reply.json()) : Option.none();

    if (Option.isNone(decoded))
    {
        return { kind: "failed", status: reply.status };
    }

    holder.osPlaygroundGithubTokens.set(installationId, { token: decoded.value.token, expiresAt: new Date(decoded.value.expires_at).getTime() });

    return { kind: "token", token: decoded.value.token };
};

export interface InstalledRepository
{
    readonly owner: string;
    readonly name: string;
    readonly defaultBranch: string;
    readonly private: boolean;
}

const RepositoryRow = Schema.Struct({
    name: Schema.String,
    owner: Schema.Struct({ login: Schema.String }),
    default_branch: Schema.String,
    private: Schema.Boolean,
});

const RepositoryPage = Schema.Struct({ total_count: Schema.Number, repositories: Schema.Array(RepositoryRow) });

const decodePage = Schema.decodeUnknownOption(RepositoryPage);

/** 한 번에 읽는 저장소의 끝. 100개씩 10쪽이다 */
const REPOSITORY_PAGES = 10;

/** 사람이 닿는 설치를 찾아 넘기는 쪽의 끝. 100개씩 10쪽이다 */
const INSTALLATION_PAGES = 10;

export type RepositoryList =
    | { readonly kind: "off" }
    | { readonly kind: "not_installed" }
    | { readonly kind: "uninstalled" }
    | { readonly kind: "failed" }
    | { readonly kind: "listed"; readonly installation: GithubInstallation; readonly repositories: ReadonlyArray<InstalledRepository> };

/**
 * 조직의 설치가 닿는 저장소. 이름 차례다. 깃허브가 설치를 모른다고 하면 조직의 설치를 풀고 `uninstalled` 다(깃허브에서 이미 풀었는데 웹훅을 놓친 경우).
 */
export const listInstalledRepositories = async (config: KernelConfig, github: GithubApp = githubApp(), deps: GithubDeps = defaultGithubDeps()): Promise<RepositoryList> =>
{
    if (github.kind === "off")
    {
        return { kind: "off" };
    }

    const installation = await config.store.getGithubInstallation(config.tenantId);

    if (installation === undefined)
    {
        return { kind: "not_installed" };
    }

    const token = await installationToken(github.app, installation.installationId, deps);

    if (token.kind === "uninstalled")
    {
        await config.store.clearGithubInstallation(config.tenantId);

        return { kind: "uninstalled" };
    }

    if (token.kind === "failed")
    {
        return { kind: "failed" };
    }

    const repositories: Array<InstalledRepository> = [];

    for (let page = 1; page <= REPOSITORY_PAGES; page += 1)
    {
        const reply = await deps.fetch(`${github.app.api}/installation/repositories?per_page=100&page=${page}`, { headers: githubHeaders(token.token) });
        const decoded = reply.ok ? decodePage(await reply.json()) : Option.none();

        if (Option.isNone(decoded))
        {
            return { kind: "failed" };
        }

        repositories.push(...decoded.value.repositories.map((row) => ({ owner: row.owner.login, name: row.name, defaultBranch: row.default_branch, private: row.private })));

        if (decoded.value.repositories.length < 100 || repositories.length >= decoded.value.total_count)
        {
            break;
        }
    }

    return {
        kind: "listed",
        installation,
        repositories: repositories.sort((left, right) => `${left.owner}/${left.name}`.localeCompare(`${right.owner}/${right.name}`)),
    };
};

/** 설치 화면으로 가는 길의 `state` 가 사는 시간 */
const STATE_TTL_MS = 10 * 60 * 1000;

const StateClaims = Schema.Struct({ purpose: Schema.Literal("github-install"), tenantId: Schema.String, userId: Schema.String, expiresAt: Schema.Number });

const decodeState = Schema.decodeUnknownOption(StateClaims);

export type InstallStart = { readonly kind: "off" } | { readonly kind: "forbidden" } | { readonly kind: "redirect"; readonly url: string };

/** 설치 화면의 주소. 조직 소유자만 연다. `state` 에 조직과 사람을 서명해 싣는다 */
export const githubInstallUrl = (config: KernelConfig, github: GithubApp = githubApp(), now: Date = new Date()): InstallStart =>
{
    if (github.kind === "off")
    {
        return { kind: "off" };
    }

    if (config.principal.kind !== "person" || !canManageGithub(config.principal))
    {
        return { kind: "forbidden" };
    }

    const state = sealClaims(serverSecret("os-playground/github-install"), { purpose: "github-install", tenantId: config.tenantId, userId: config.principal.userId, expiresAt: now.getTime() + STATE_TTL_MS });

    return { kind: "redirect", url: `${github.app.web}/apps/${encodeURIComponent(github.app.slug)}/installations/new?state=${encodeURIComponent(state)}` };
};

export interface InstallCallback
{
    readonly installationId: string | null;
    readonly code: string | null;
    readonly state: string | null;
}

export type InstallOutcome =
    | { readonly kind: "off" }
    | { readonly kind: "forbidden" }
    | { readonly kind: "bad_state" }
    | { readonly kind: "not_yours" }
    | { readonly kind: "taken" }
    | { readonly kind: "failed" }
    | { readonly kind: "installed"; readonly installation: GithubInstallation };

const AccessReply = Schema.Struct({ access_token: Schema.String });

const UserInstallations = Schema.Struct({
    total_count: Schema.Number,
    installations: Schema.Array(Schema.Struct({ id: Schema.Number, account: Schema.Struct({ login: Schema.String, type: Schema.String }) })),
});

const decodeAccess = Schema.decodeUnknownOption(AccessReply);

const decodeUserInstallations = Schema.decodeUnknownOption(UserInstallations);

const Membership = Schema.Struct({ state: Schema.String, role: Schema.String });

const UserReply = Schema.Struct({ login: Schema.String });

const decodeMembership = Schema.decodeUnknownOption(Membership);

const decodeUser = Schema.decodeUnknownOption(UserReply);

/** 설치한 사람이 설치 계정을 관리하는지 가를 깃허브의 답을 받는다. 판정은 `managesGithubAccount` 가 한다 */
const accountEvidence = async (app: GithubAppConfig, token: string, account: { readonly login: string; readonly type: string }, deps: GithubDeps): Promise<GithubAccountEvidence | "failed"> =>
{
    if (githubAccountType(account.type) === "Organization")
    {
        const reply = await deps.fetch(`${app.api}/user/memberships/orgs/${encodeURIComponent(account.login)}`, { headers: githubHeaders(token) });

        if (reply.status === 403 || reply.status === 404)
        {
            return { kind: "none" };
        }

        const decoded = reply.ok ? decodeMembership(await reply.json()) : Option.none();

        return Option.isNone(decoded) ? "failed" : { kind: "membership", ...decoded.value };
    }

    const reply = await deps.fetch(`${app.api}/user`, { headers: githubHeaders(token) });
    const decoded = reply.ok ? decodeUser(await reply.json()) : Option.none();

    return Option.isNone(decoded) ? "failed" : { kind: "user", login: decoded.value.login };
};

/** 설치한 사람의 토큰으로 그 사람이 닿는 설치에서 번호를 찾고, 그 사람이 설치 계정을 관리하는지 본다. 아니면 `undefined` 다 */
const userInstallation = async (app: GithubAppConfig, code: string, installationId: number, deps: GithubDeps): Promise<{ readonly login: string; readonly type: string } | "failed" | undefined> =>
{
    const exchanged = await deps.fetch(`${app.web}/login/oauth/access_token`, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json", "user-agent": "os-playground" },
        body: JSON.stringify({ client_id: app.clientId, client_secret: app.clientSecret, code }),
    });
    const access = exchanged.ok ? decodeAccess(await exchanged.json()) : Option.none();

    if (Option.isNone(access))
    {
        return "failed";
    }

    for (let page = 1; page <= INSTALLATION_PAGES; page += 1)
    {
        const reply = await deps.fetch(`${app.api}/user/installations?per_page=100&page=${page}`, { headers: githubHeaders(access.value.access_token) });
        const decoded = reply.ok ? decodeUserInstallations(await reply.json()) : Option.none();

        if (Option.isNone(decoded))
        {
            return "failed";
        }

        const found = decoded.value.installations.find((row) => row.id === installationId);

        if (found !== undefined)
        {
            const evidence = await accountEvidence(app, access.value.access_token, found.account, deps);

            return evidence === "failed" ? "failed" : managesGithubAccount({ login: found.account.login, type: githubAccountType(found.account.type) }, evidence) ? found.account : undefined;
        }

        if (decoded.value.installations.length < 100)
        {
            return undefined;
        }
    }

    return undefined;
};

/**
 * 깃허브의 설치 화면에서 돌아온 콜백. `state` 가 이 조직 · 이 사람 · 10분 안이고, 호출한 사람이 소유자이며, 설치한 사람이 그 설치에 닿고 설치 계정을 관리할 때만 조직에 붙인다.
 */
export const completeGithubInstall = async (callback: InstallCallback, config: KernelConfig, github: GithubApp = githubApp(), deps: GithubDeps = defaultGithubDeps()): Promise<InstallOutcome> =>
{
    if (github.kind === "off")
    {
        return { kind: "off" };
    }

    if (config.principal.kind !== "person" || !canManageGithub(config.principal))
    {
        return { kind: "forbidden" };
    }

    const claims = callback.state === null ? undefined : openClaims(serverSecret("os-playground/github-install"), callback.state);
    const state = claims === undefined ? Option.none() : decodeState(claims);
    const installationId = Number(callback.installationId ?? "");

    if (!installStateHolds(Option.getOrUndefined(state), { tenantId: config.tenantId, userId: config.principal.userId }, deps.now().getTime()))
    {
        return { kind: "bad_state" };
    }

    if (!validInstallationId(installationId) || callback.code === null || callback.code === "")
    {
        return { kind: "not_yours" };
    }

    const account = await userInstallation(github.app, callback.code, installationId, deps);

    if (account === "failed")
    {
        return { kind: "failed" };
    }

    if (account === undefined)
    {
        return { kind: "not_yours" };
    }

    const saved = await config.store.saveGithubInstallation({
        tenantId: config.tenantId,
        installationId,
        account: account.login,
        accountType: githubAccountType(account.type),
        installedBy: config.principal.userId,
        installedAt: deps.now().toISOString(),
    });

    return saved === "taken" ? { kind: "taken" } : { kind: "installed", installation: saved };
};

/** 깃허브 화면의 머리. 앱이 켜졌는지 · 호출한 사람이 설치를 붙이고 풀 수 있는지 · 조직의 설치다 */
export interface GithubStatus
{
    readonly enabled: boolean;
    readonly canManage: boolean;
    readonly installation?: Pick<GithubInstallation, "account" | "accountType" | "installedAt">;
}

export const githubStatus = async (config: KernelConfig, github: GithubApp = githubApp()): Promise<GithubStatus> =>
{
    const installation = await config.store.getGithubInstallation(config.tenantId);

    return {
        enabled: github.kind === "on",
        canManage: canManageGithub(config.principal),
        ...(installation === undefined ? {} : { installation: { account: installation.account, accountType: installation.accountType, installedAt: installation.installedAt } }),
    };
};

/** 조직의 설치를 푼다(우리 쪽 줄만). 깃허브의 설치는 사람이 깃허브에서 푼다. 소유자만 푼다 */
export const removeGithubInstall = async (config: KernelConfig): Promise<"removed" | "forbidden" | "none"> =>
{
    if (config.principal.kind !== "person" || !canManageGithub(config.principal))
    {
        return "forbidden";
    }

    const removed = await config.store.clearGithubInstallation(config.tenantId);

    // ⚠ 푼 설치의 토큰을 프로세스에 남기지 않는다
    forgetGithubTokens();

    return removed ? "removed" : "none";
};
