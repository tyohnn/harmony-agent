import { type RepositorySource } from "@os-playground/agents";
import { Option, Schema } from "effect";

import { type KernelConfig } from "./config";
import { defaultGithubDeps, githubApp, githubHeaders, installationToken, type GithubApp, type GithubDeps } from "./github-app";

/**
 * 조직의 설치로 저장소 하나에 닿기(2026-11-08). 받을 커밋을 정하고 그 커밋의 tar.gz 를 받는다. 펼치는 일은 `repository-seed.ts` 가 한다.
 * ⚠ 설치 토큰은 이 파일과 `github-app.ts` 밖으로 나가지 않는다. 받은 바이트만 넘긴다.
 */
/** 저장소 하나를 받을 준비. 설치 토큰과 브랜치의 커밋이다. 실패하면 사람에게 보일 이유이다 */
export type RepositoryAccess =
    | { readonly kind: "ready"; readonly token: string; readonly sha: string; readonly branch: string }
    | { readonly kind: "unavailable"; readonly reason: string };

const RepoInfo = Schema.Struct({ default_branch: Schema.String });

const CommitInfo = Schema.Struct({ sha: Schema.String });

const decodeRepoInfo = Schema.decodeUnknownOption(RepoInfo);

const decodeCommit = Schema.decodeUnknownOption(CommitInfo);

/** 조직의 설치로 저장소에 닿는지 보고, 받을 커밋을 정한다. 이유는 해요체다 */
export const repositoryAccess = async (repository: RepositorySource, config: KernelConfig, github: GithubApp = githubApp(), deps: GithubDeps = defaultGithubDeps()): Promise<RepositoryAccess> =>
{
    if (github.kind === "off")
    {
        return { kind: "unavailable", reason: "지금은 깃허브를 쓸 수 없어 저장소를 받지 못했어요. 운영자에게 알려 주세요." };
    }

    const installation = await config.store.getGithubInstallation(config.tenantId);

    if (installation === undefined)
    {
        return { kind: "unavailable", reason: "조직에 깃허브 앱이 없어 저장소를 받지 못했어요. 사용자 지정 › 깃허브에서 설치해 주세요." };
    }

    const token = await installationToken(github.app, installation.installationId, deps);

    if (token.kind === "uninstalled")
    {
        await config.store.clearGithubInstallation(config.tenantId);

        return { kind: "unavailable", reason: "깃허브에서 앱이 삭제돼 저장소를 받지 못했어요. 사용자 지정 › 깃허브에서 다시 설치해 주세요." };
    }

    if (token.kind === "failed")
    {
        return { kind: "unavailable", reason: "깃허브가 답하지 않아 저장소를 받지 못했어요. 잠시 뒤 다시 보내 주세요." };
    }

    const path = `${github.app.api}/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}`;
    const unreachable = { kind: "unavailable", reason: `깃허브 앱이 ${repository.owner}/${repository.name}에 접근할 수 없어요. 사용자 지정 › 깃허브의 「저장소 선택하기」에서 이 저장소를 선택해 주세요.` } as const;
    let branch = repository.branch;

    if (branch === undefined)
    {
        const info = await deps.fetch(path, { headers: githubHeaders(token.token) });
        const decoded = info.ok ? decodeRepoInfo(await info.json()) : Option.none();

        if (Option.isNone(decoded))
        {
            return unreachable;
        }

        branch = decoded.value.default_branch;
    }

    const commit = await deps.fetch(`${path}/commits/${encodeURIComponent(branch)}`, { headers: githubHeaders(token.token) });
    const decoded = commit.ok ? decodeCommit(await commit.json()) : Option.none();

    if (Option.isNone(decoded))
    {
        return commit.status === 404 || commit.status === 422
            ? { kind: "unavailable", reason: `${repository.owner}/${repository.name}에 ${branch} 브랜치가 없어요. 환경에서 브랜치를 고쳐 주세요.` }
            : unreachable;
    }

    return { kind: "ready", token: token.token, sha: decoded.value.sha, branch };
};

/** 저장소의 한 커밋을 tar.gz 로 받는다. 깃허브는 codeload 로 넘기고, fetch 가 따라간다 */
export const repositoryTarball = async (repository: RepositorySource, access: Extract<RepositoryAccess, { kind: "ready" }>, github: Extract<GithubApp, { kind: "on" }>, deps: GithubDeps): Promise<Response> =>
    deps.fetch(`${github.app.api}/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}/tarball/${access.sha}`, { headers: githubHeaders(access.token) });
