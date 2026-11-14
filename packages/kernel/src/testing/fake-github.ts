import { execFileSync } from "node:child_process";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { GithubApp, GithubDeps, GithubFetch } from "../github-app";

/**
 * 시험용 가짜 깃허브. 앱 JWT 로 설치 토큰을 내고, 설치 토큰으로 저장소 목록 · 저장소 · 커밋 · tar.gz 를 준다. 사람의 `code` 를 사람 토큰으로 바꾸고,
 * 사람 토큰으로 그 사람이 닿는 설치를 준다. 호출한 주소와 머리를 모두 적어 시험이 토큰이 어디로 갔는지 본다.
 *
 * ⚠ JWT 는 앱의 공개 키로 서명을 확인한다. 진짜 깃허브처럼 서명이 틀리면 401 이다.
 */
export interface FakeRepository
{
    readonly owner: string;
    readonly name: string;
    readonly defaultBranch: string;
    readonly branches: Readonly<Record<string, string>>;
    readonly files: Readonly<Record<string, string>>;
    readonly executable?: ReadonlyArray<string>;
    readonly private?: boolean;
}

export interface FakeGithub
{
    readonly github: Extract<GithubApp, { kind: "on" }>;
    readonly deps: GithubDeps;
    readonly calls: Array<{ readonly url: string; readonly method: string; readonly headers: Readonly<Record<string, string>> }>;
    /** 설치마다 닿는 저장소. 삭제하면 깃허브에서 설치를 푼 것이다 */
    readonly installations: Map<number, { readonly account: string; readonly type: "User" | "Organization"; readonly repositories: Array<FakeRepository> }>;
    /** `code` 마다 그 사람이 닿는 설치 번호. 닿는 설치의 계정을 모두 관리한다(조직의 관리자 · 개인 계정의 주인) */
    readonly people: Map<string, ReadonlyArray<number>>;
    /** 설치에 닿기만 하고 계정은 관리하지 못하는 사람의 `code`(저장소 하나만 읽는 구성원) */
    readonly readers: Set<string>;
    /** 내준 설치 토큰 */
    readonly tokens: Array<string>;
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const tarballOf = (repository: FakeRepository, sha: string): Uint8Array =>
{
    const dir = mkdtempSync(join(tmpdir(), "fake-github-"));
    const top = `${repository.owner}-${repository.name}-${sha.slice(0, 7)}`;

    try
    {
        for (const [path, content] of Object.entries(repository.files))
        {
            const target = join(dir, top, ...path.split("/"));

            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, content, { mode: (repository.executable ?? []).includes(path) ? 0o755 : 0o644 });
        }

        mkdirSync(join(dir, top), { recursive: true });
        execFileSync("tar", ["-czf", join(dir, "out.tar.gz"), "-C", dir, top]);

        return readFileSync(join(dir, "out.tar.gz"));
    }
    finally
    {
        rmSync(dir, { recursive: true, force: true });
    }
};

/** 앱의 키 한 쌍(PEM). e2e 는 창과 가짜 깃허브가 같은 쌍을 나눠 갖도록 밖에서 짓는다 */
export interface FakeGithubKeys
{
    readonly privateKey: string;
    readonly publicKey: string;
}

export const fakeGithubKeys = (): FakeGithubKeys =>
{
    const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });

    return { privateKey: pair.privateKey.export({ type: "pkcs1", format: "pem" }).toString(), publicKey: pair.publicKey.export({ type: "spki", format: "pem" }).toString() };
};

export const fakeGithub = (now: () => Date = () => new Date("2026-11-08T10:00:00.000Z"), keys: FakeGithubKeys = fakeGithubKeys()): FakeGithub =>
{
    const { privateKey, publicKey } = keys;
    const github = {
        kind: "on",
        app: {
            appId: "424242",
            privateKey,
            slug: "os-playground-test",
            clientId: "Iv1.test",
            clientSecret: "client-secret",
            webhookSecret: "webhook-secret",
            api: "https://api.github.test",
            web: "https://github.test",
        },
    } as const;
    const calls: FakeGithub["calls"] = [];
    const installations: FakeGithub["installations"] = new Map();
    const people: FakeGithub["people"] = new Map();
    const readers: FakeGithub["readers"] = new Set();
    const personCodes = new Map<string, string>();
    const tokens: Array<string> = [];
    const tokenOwner = new Map<string, number>();
    const personTokens = new Map<string, ReadonlyArray<number>>();

    const validJwt = (token: string): boolean =>
    {
        const [head, body, signature] = token.split(".");

        if (head === undefined || body === undefined || signature === undefined)
        {
            return false;
        }

        const verifier = createVerify("RSA-SHA256");

        verifier.update(`${head}.${body}`);

        return verifier.verify(publicKey, Buffer.from(signature, "base64url"));
    };

    const bearer = (headers: Readonly<Record<string, string>>): string => (headers.authorization ?? "").replace(/^Bearer /, "");

    const repositoryOf = (installationId: number | undefined, owner: string, name: string): FakeRepository | undefined =>
        installationId === undefined ? undefined : installations.get(installationId)?.repositories.find((row) => row.owner === owner && row.name === name);

    const fetch: GithubFetch = async (url, init) =>
    {
        const method = init.method ?? "GET";

        calls.push({ url, method, headers: init.headers });

        const parsed = new URL(url);
        const path = parsed.pathname;
        const tokenMatch = /^\/app\/installations\/(\d+)\/access_tokens$/.exec(path);

        if (tokenMatch !== null && method === "POST")
        {
            if (!validJwt(bearer(init.headers)))
            {
                return json({ message: "Bad credentials" }, 401);
            }

            const id = Number(tokenMatch[1]);

            if (!installations.has(id))
            {
                return json({ message: "Not Found" }, 404);
            }

            const token = `ghs_${id}_${tokens.length}`;

            tokens.push(token);
            tokenOwner.set(token, id);

            return json({ token, expires_at: new Date(now().getTime() + 3600_000).toISOString() }, 201);
        }

        if (path === "/login/oauth/access_token" && method === "POST")
        {
            const body = JSON.parse(init.body ?? "{}") as { code?: string; client_secret?: string };
            const reach = body.code === undefined ? undefined : people.get(body.code);

            if (reach === undefined || body.client_secret !== github.app.clientSecret)
            {
                return json({ error: "bad_verification_code" });
            }

            const token = `ghu_${body.code}`;

            personTokens.set(token, reach);
            personCodes.set(token, body.code ?? "");

            return json({ access_token: token, token_type: "bearer" });
        }

        if (path === "/user/installations")
        {
            const reach = personTokens.get(bearer(init.headers));

            if (reach === undefined)
            {
                return json({ message: "Bad credentials" }, 401);
            }

            const rows = reach.flatMap((id) =>
            {
                const found = installations.get(id);

                return found === undefined ? [] : [{ id, account: { login: found.account, type: found.type } }];
            });

            return json({ total_count: rows.length, installations: rows });
        }

        const personCode = personCodes.get(bearer(init.headers));
        const accounts = (personTokens.get(bearer(init.headers)) ?? []).flatMap((id) => [installations.get(id)].filter((found) => found !== undefined));
        const membership = /^\/user\/memberships\/orgs\/([^/]+)$/.exec(path);

        if (personCode !== undefined && membership !== null)
        {
            const org = decodeURIComponent(membership[1] ?? "");
            const member = accounts.some((row) => row.type === "Organization" && row.account === org);

            return member ? json({ state: "active", role: readers.has(personCode) ? "member" : "admin" }) : json({ message: "Not Found" }, 404);
        }

        if (personCode !== undefined && path === "/user")
        {
            const own = accounts.find((row) => row.type === "User");

            return json({ login: readers.has(personCode) || own === undefined ? `person-${personCode}` : own.account });
        }

        const installationId = tokenOwner.get(bearer(init.headers));

        if (installationId === undefined || !installations.has(installationId))
        {
            return json({ message: "Bad credentials" }, 401);
        }

        if (path === "/installation/repositories")
        {
            const all = installations.get(installationId)?.repositories ?? [];
            const page = Number(parsed.searchParams.get("page") ?? "1");
            const slice = all.slice((page - 1) * 100, page * 100);

            return json({ total_count: all.length, repositories: slice.map((row) => ({ name: row.name, owner: { login: row.owner }, default_branch: row.defaultBranch, private: row.private ?? false })) });
        }

        const repoMatch = /^\/repos\/([^/]+)\/([^/]+)(?:\/(commits|tarball)\/(.+))?$/.exec(path);
        const repository = repoMatch === null ? undefined : repositoryOf(installationId, decodeURIComponent(repoMatch[1] ?? ""), decodeURIComponent(repoMatch[2] ?? ""));

        if (repoMatch === null || repository === undefined)
        {
            return json({ message: "Not Found" }, 404);
        }

        if (repoMatch[3] === undefined)
        {
            return json({ name: repository.name, default_branch: repository.defaultBranch });
        }

        const ref = decodeURIComponent(repoMatch[4] ?? "");

        if (repoMatch[3] === "commits")
        {
            const sha = repository.branches[ref];

            return sha === undefined ? json({ message: "No commit found for SHA" }, 422) : json({ sha });
        }

        return Object.values(repository.branches).includes(ref)
            ? new Response(tarballOf(repository, ref), { status: 200, headers: { "content-type": "application/x-gzip" } })
            : json({ message: "Not Found" }, 404);
    };

    return { github, deps: { fetch, now }, calls, installations, people, readers, tokens };
};
