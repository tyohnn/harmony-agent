import { repositoryLabel, type Environment, type RepositorySource } from "@os-playground/agents";

import { type KernelConfig } from "./config";
import { defaultEnvironmentOf, environmentOfTurn } from "./environments";
import { defaultGithubDeps, githubApp, type GithubApp, type GithubDeps } from "./github-app";
import { repositoryAccess, repositoryTarball } from "./github-repository";
import { untarGz } from "./untar";
import { type Seed } from "./workspace";

/**
 * 환경이 선택한 깃허브 저장소를 작업 폴더의 원본(`Seed`)으로 받는다(2026-11-08). 로컬 자리는 이 원본을 디스크에 펼치고(`workspace.ts`), 샌드박스 자리는
 * 샌드박스에 쓴다(`runner/sandbox.ts`).
 *
 * ⚠ **서버가 받는다.** 조직의 설치 토큰으로 한 커밋의 tar.gz 를 받아 메모리에서 푼다(`untar.ts`, 서버에 `tar` 가 없을 수 있다). 토큰은 원본에 싣지 않고, 원격 주소는
 *    토큰 없는 `https://github.com/<owner>/<name>.git` 이다. 샌드박스와 에이전트의 셸은 토큰을 보지 못한다.
 * ⚠ **받을 수 없으면 던진다**(`SeedUnavailable`). 이유는 해요체이고 턴이 그대로 사람에게 보인다. 작업 폴더는 서지 않아 다음 턴에 다시 받는다.
 * ⚠ 받는 바이트(`TARBALL_LIMIT`)와 풀린 바이트(`UNPACKED_LIMIT`)에 끝이 있다. 넘으면 받지 않는다.
 * ⚠ 원본을 선택하는 함수(`seedOfEnvironment`)는 저장소가 없으면 `undefined` 를 준다. 호출하는 쪽은 지금처럼 선다(로컬은 본보기, 운영은 빈 폴더).
 */
export class SeedUnavailable extends Error
{
    readonly reason: string;

    constructor(reason: string)
    {
        super(reason);
        this.reason = reason;
        this.name = "SeedUnavailable";
    }
}

/** 받을 tar.gz 의 끝(바이트) */
export const TARBALL_LIMIT = 100 * 1024 * 1024;

/** 풀린 tar 의 끝(바이트) */
export const UNPACKED_LIMIT = 300 * 1024 * 1024;

/** 응답의 몸을 끝까지 읽되 끝을 넘으면 멈춘다 */
const readLimited = async (reply: Response, limit: number): Promise<Uint8Array | undefined> =>
{
    const declared = Number(reply.headers.get("content-length") ?? "0");

    if (declared > limit || reply.body === null)
    {
        return declared > limit ? undefined : new Uint8Array(await reply.arrayBuffer());
    }

    const chunks: Array<Uint8Array> = [];
    let size = 0;

    const reader = reply.body.getReader();

    for (let next = await reader.read(); !next.done; next = await reader.read())
    {
        size += next.value.byteLength;

        if (size > limit)
        {
            await reader.cancel();

            return undefined;
        }

        chunks.push(next.value);
    }

    return Buffer.concat(chunks);
};

/** 저장소 하나를 원본으로 받는다. 받지 못하면 `SeedUnavailable` 을 던진다 */
export const repositorySeed = async (repository: RepositorySource, config: KernelConfig, github: GithubApp = githubApp(), deps: GithubDeps = defaultGithubDeps()): Promise<Seed> =>
{
    const access = await repositoryAccess(repository, config, github, deps);

    if (access.kind === "unavailable" || github.kind === "off")
    {
        throw new SeedUnavailable(access.kind === "unavailable" ? access.reason : "지금은 깃허브를 쓸 수 없어 저장소를 받지 못했어요. 운영자에게 알려 주세요.");
    }

    const reply = await repositoryTarball(repository, access, github, deps);
    const bytes = reply.ok ? await readLimited(reply, TARBALL_LIMIT) : undefined;

    if (!reply.ok)
    {
        throw new SeedUnavailable(`깃허브에서 ${repository.owner}/${repository.name} 저장소를 받지 못했어요. 잠시 뒤 다시 보내 주세요.`);
    }

    if (bytes === undefined)
    {
        throw new SeedUnavailable(`${repository.owner}/${repository.name} 저장소가 너무 커서 받지 못했어요. 100MB까지 받을 수 있어요.`);
    }

    let files: Seed["files"];

    try
    {
        files = untarGz(bytes, UNPACKED_LIMIT);
    }
    catch
    {
        throw new SeedUnavailable(`${repository.owner}/${repository.name} 저장소를 받지 못했어요. 잠시 뒤 다시 보내 주세요.`);
    }

    return {
        files,
        message: `저장소 ${repositoryLabel({ ...repository, branch: access.branch })} (${access.sha.slice(0, 12)})`,
        remote: `${github.app.web}/${repository.owner}/${repository.name}.git`,
    };
};

/**
 * 환경의 작업 폴더 원본. 저장소를 선택하지 않았으면 `undefined` 다(지금처럼 선다). 같은 차례에서 여러 번 호출해도 한 번만 받는다.
 */
export const seedOfEnvironment = (environment: Pick<Environment, "computer"> | undefined, config: KernelConfig, github: GithubApp = githubApp(), deps: GithubDeps = defaultGithubDeps()): (() => Promise<Seed>) | undefined =>
{
    const repository = environment?.computer.repository;

    if (repository === undefined)
    {
        return undefined;
    }

    let pending: Promise<Seed> | undefined;

    return () =>
    {
        pending ??= repositorySeed(repository, config, github, deps);

        return pending;
    };
};

/**
 * 세션의 작업 폴더 원본. 고용한 에이전트의 세션이면 그 컴퓨터가 뜬 설정의 저장소이고(컴퓨터가 없으면 고용한 에이전트가 가리키는 환경), 고용한 에이전트 없는 세션이면 세션이 적은 환경
 * (없으면 실행 주체의 기본 환경)의 저장소다. 저장소가 없으면 `undefined` 다.
 *
 * ⚠ 뜬 설정을 따르는 이유는 「옛 설정」과 맞추려는 것이다. 환경의 저장소를 바꿔도 컴퓨터를 다시 띄우기 전에는 새로 서는 자리도 옛 저장소로 선다.
 * ⚠ **이미 선 자리는 다시 띄워도 삭제하지 않는다.** 에이전트가 고친 것이 사라지기 때문이다. 다시 띄운 뒤 새로 서는 자리부터 새 저장소다.
 */
export const seedForSession = async (session: { readonly id: string; readonly instanceId?: string }, config: KernelConfig, github: GithubApp = githubApp(), deps: GithubDeps = defaultGithubDeps()): Promise<(() => Promise<Seed>) | undefined> =>
{
    if (session.instanceId !== undefined)
    {
        const deployment = await config.store.getAgentInstance(config.tenantId, session.instanceId);

        if (deployment === undefined)
        {
            return undefined;
        }

        // ⚠ 환경이 적히지 않은 고용한 에이전트의 컴퓨터는 기본 설정으로 떠 있다. 그 턴은 실행 주체의 기본 환경의 저장소로 펼친다(2026-11-19)
        const computer = deployment.environmentId === undefined ? undefined : await config.store.getComputer(config.tenantId, deployment.id);

        if (computer !== undefined)
        {
            return seedOfEnvironment({ computer: computer.spec.computer }, config, github, deps);
        }

        return seedOfEnvironment(await environmentOfTurn(deployment, config), config, github, deps);
    }

    const record = await config.store.getSession(config.tenantId, session.id);
    const recorded = record?.environmentId === undefined ? undefined : await config.store.getEnvironment(config.tenantId, record.environmentId);

    return seedOfEnvironment(recorded ?? await defaultEnvironmentOf(config), config, github, deps);
};
