import { Sandbox, type NetworkPolicy } from "@vercel/sandbox";
import type { SandboxNetworkPolicy } from "@os-playground/agents";

import { INSTALL_LOCK } from "./sandbox-install";
import type { SandboxApi, SandboxMachine, SandboxOpenRequest } from "./sandbox-port";

/**
 * 샌드박스 포트의 Vercel Sandbox 구현(실행 구조 C-6). 자리마다 이름이 있는 지속 샌드박스(`persistent: true`)를 켠다. 멈출 때 디스크를 스냅숏하고,
 * 같은 이름으로 다시 켜면 그 디스크로 이어 간다.
 *
 * ⚠ **자격은 서버에만 있다.** Vercel 에서는 함수의 OIDC 토큰을 SDK 가 스스로 읽고, 로컬에서는 `VERCEL_TOKEN` · `VERCEL_TEAM_ID` · `VERCEL_PROJECT_ID` 를
 *    넘긴다. 샌드박스 안의 실행기에는 어느 것도 가지 않는다.
 * ⚠ 샌드박스는 일하지 않으면 `timeout` 뒤에 멈춘다(스냅숏이 남는다). 턴 하나가 그보다 길면 명령이 끊기므로 Workflow 의 조각 마감보다 넉넉히 둔다.
 * ⚠ `user` 를 준 명령은 기본 사용자가 `sudo -u` 로 그 사용자로 바꿔 실행하고, `sudo` 를 준 명령은 root 로 실행된다. 둘 다 없으면 기본 사용자다.
 * ⚠ **다른 사용자로 실행할 때 환경을 argv 에 싣지 않는다**(`asUser`). SDK 의 `asUser().runCommand` 는 환경을 `env KEY=VAL` 로 명령줄에 실어, 턴의 대리 키가
 *    Vercel 의 명령 기록과 샌드박스의 `/proc/<pid>/cmdline` 에 남는다. 명령의 `env` 칸으로 넘기고 `sudo --preserve-env` 가 그 이름들만 잇는다.
 * ⚠ 이미지는 Vercel 의 `universal`(Ubuntu, `SANDBOX_IMAGE`)이다. Node · npm · git · python 이 깔려 있어 실행기는 그 Node 로 실행되고 SDK 는 그 npm 으로 깐다.
 *    기본 사용자는 `ubuntu`, HOME 은 `/vercel` 이고 `/vercel/sandbox` 는 없다(`sandbox-install.ts` 의 `ensureAgent` 가 세운다). 옛 런타임 `node24`(Amazon Linux)는
 *    2026-11-19 에 걷었다. 환경의 패키지(apt · pip …)를 기준 스냅숏에 까는 일은 아직 하지 않는다.
 * ⚠ 이름 있는 샌드박스는 세울 때의 이미지로 다시 켜진다. 이미지를 바꾸면 `sandbox.ts` 의 `SANDBOX_LAYOUT` 을 올려 새 이름으로 세운다.
 * ⚠ 포트는 처음 세울 때만 정해진다(`ports`). 브라우저 문지기의 포트(13b) 없이 세운 자리는 `domain()` 이 없어 브라우저를 열지 못하고, 그 자리의 샌드박스를 삭제하고 다시 세워야 한다.
 */
const IDLE_TIMEOUT_MS = 45 * 60 * 1000;

/** 스냅숏을 몇 개 남기는지. 쉬는 자리의 저장 비용을 줄인다 */
const KEEP_SNAPSHOTS = 1;

export interface VercelSandboxOptions
{
    readonly credentials?: { readonly token: string; readonly teamId: string; readonly projectId: string };
    /** 새로 세울 샌드박스의 지역(`select.ts` 의 `sandboxRegion`). 이미 있는 이름은 만든 지역 그대로 켠다 */
    readonly region?: string;
    /** SDK 가 호출할 `fetch`. 프록시 뒤에서 시험할 때만 넣는다 */
    readonly fetch?: typeof fetch;
}

/** 로컬에서 쓸 자격. 셋이 다 있어야 한다. Vercel 에서는 넣지 않아도 OIDC 로 된다 */
export const vercelCredentials = (env: NodeJS.ProcessEnv): VercelSandboxOptions["credentials"] =>
{
    const token = env.VERCEL_TOKEN ?? "";
    const teamId = env.VERCEL_TEAM_ID ?? "";
    const projectId = env.VERCEL_PROJECT_ID ?? "";

    return token === "" || teamId === "" || projectId === "" ? undefined : { token, teamId, projectId };
};

const decoder = new TextDecoder();

/** 설치의 잠금이 있는 동안 기다렸다가 명령으로 바뀌는 셸. 15분을 넘기면 포기한다 */
const AWAIT_INSTALL = `i=0; while [ -e ${INSTALL_LOCK} ]; do i=$((i+1)); if [ "$i" -gt 900 ]; then exit 75; fi; sleep 1; done; exec "$@"`;

/**
 * `user` 로 실행하는 명령. 환경은 명령의 `env` 칸으로 넘기고 sudo 가 그 이름들만 잇는다.
 *
 * ⚠ 설치하느라 정책을 넓힌 동안(`sandbox-install.ts` 의 `frozenWhileWidened`)에는 에이전트가 실행되면 안 된다. 그 동안 새로 띄운 명령은 잠금이 풀릴 때까지
 *    기다리고, 기다리기 전에 뜬 것은 설치하는 쪽이 멈춘다.
 */
export const asUser = (user: string, cmd: string, args: ReadonlyArray<string>, env: Readonly<Record<string, string>> = {}): { readonly cmd: string; readonly args: Array<string> } =>
{
    const names = Object.keys(env);

    return { cmd: "sudo", args: [...(names.length === 0 ? [] : [`--preserve-env=${names.join(",")}`]), "-n", "-u", user, "--", "/bin/sh", "-c", AWAIT_INSTALL, "os-await-install", cmd, ...args] };
};

/**
 * 우리 정책을 Vercel Sandbox 의 정책으로. 헤더를 붙일 호스트가 없으면 목록 꼴, 있으면 호스트마다 규칙을 적는 꼴이다(그 호스트로 가는 요청은 모두
 * `transform` 으로 헤더를 받는다). 헤더는 샌드박스 바깥의 프록시가 붙여 실행기 안에서는 보이지 않는다.
 */
export const vercelPolicy = (policy: SandboxNetworkPolicy): NetworkPolicy =>
{
    if (policy === "allow-all")
    {
        return policy;
    }

    const inject = policy.inject ?? [];

    if (inject.length === 0)
    {
        return { allow: [...policy.allow] };
    }

    // ⚠ 헤더를 붙일 호스트는 목록에 없어도 늘 규칙으로 적는다. 빠지면 그 호스트의 요청에 헤더가 조용히 붙지 않는다
    const rules = new Map(inject.map((entry) => [entry.host, [{ transform: [{ headers: { ...entry.headers } }] }]]));
    const hosts = [...new Set([...policy.allow, ...rules.keys()])];

    return { allow: Object.fromEntries(hosts.map((host) => [host, rules.get(host) ?? []])) };
};

/** 자리의 샌드박스를 세우는 이미지. Vercel 이 관리하는 Ubuntu 이미지이고 태그를 적지 않아 늘 최신이다 */
export const SANDBOX_IMAGE = "vercel/sandbox/universal";

/** 자리의 샌드박스를 켜는 값. 자격과 `fetch` 는 `vercelSandboxes` 가 더한다 */
export const sandboxParams = (request: SandboxOpenRequest, options: Pick<VercelSandboxOptions, "region">) => ({
    name: request.name,
    ...(options.region === undefined ? {} : { region: options.region }),
    persistent: true,
    image: SANDBOX_IMAGE,
    resources: { vcpus: request.vcpus },
    ports: [...request.ports],
    timeout: IDLE_TIMEOUT_MS,
    tags: { ...request.tags },
    keepLastSnapshots: { count: KEEP_SNAPSHOTS },
});

export const vercelSandboxes = (options: VercelSandboxOptions = {}): SandboxApi => ({
    open: async (request): Promise<SandboxMachine> =>
    {
        const sandbox = await Sandbox.getOrCreate({
            ...(options.credentials ?? {}),
            ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
            ...sandboxParams(request, options),
        });

        return {
            name: request.name,
            readFile: async (path) =>
            {
                const buffer = await sandbox.readFileToBuffer({ path });

                return buffer === null ? undefined : decoder.decode(buffer);
            },
            writeFiles: async (files) =>
            {
                await sandbox.writeFiles(files.map((file) => ({ path: file.path, content: file.content })));
            },
            run: async (cmd, args, runOptions) =>
            {
                const command = runOptions.user === undefined ? { cmd, args: [...args] } : asUser(runOptions.user, cmd, args, runOptions.env);
                const finished = await sandbox.runCommand({
                    ...command,
                    ...(runOptions.cwd === undefined ? {} : { cwd: runOptions.cwd }),
                    ...(runOptions.env === undefined ? {} : { env: { ...runOptions.env } }),
                    ...(runOptions.sudo === true ? { sudo: true } : {}),
                });
                const [stdout, stderr] = await Promise.all([finished.stdout(), finished.stderr()]);

                return { exitCode: finished.exitCode, stdout, stderr };
            },
            spawn: async (cmd, args, spawnOptions) =>
            {
                const target = spawnOptions.user === undefined ? { cmd, args: [...args] } : asUser(spawnOptions.user, cmd, args, spawnOptions.env);
                const command = await sandbox.runCommand({ ...target, cwd: spawnOptions.cwd, env: { ...spawnOptions.env }, stdin: true, detached: true });

                return {
                    output: (async function* (): AsyncGenerator<{ readonly stream: "stdout" | "stderr"; readonly data: string }>
                    {
                        for await (const log of command.logs())
                        {
                            yield { stream: log.stream, data: log.data };
                        }
                    })(),
                    write: async (data) =>
                    {
                        await command.writeStdin(data);
                    },
                    closeInput: async () =>
                    {
                        await command.closeStdin();
                    },
                    kill: async () =>
                    {
                        await command.kill("SIGTERM");
                    },
                };
            },
            setNetwork: async (policy) =>
            {
                await sandbox.update({ networkPolicy: vercelPolicy(policy) });
            },
            // ⚠ `domain()` 은 그 포트가 라우트에 없으면 던진다. 포트 없이 세운 옛 샌드박스는 `undefined` 로 답해 호출하는 쪽이 이유를 알린다
            domain: (port) =>
            {
                try
                {
                    return sandbox.domain(port);
                }
                catch
                {
                    return undefined;
                }
            },
        };
    },
});
