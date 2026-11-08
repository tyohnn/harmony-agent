import { Sandbox } from "@vercel/sandbox";

import type { SandboxApi, SandboxMachine } from "./sandbox";

/**
 * 샌드박스 포트의 Vercel Sandbox 구현(실행 구조 C-6). 자리마다 이름이 있는 지속 샌드박스(`persistent: true`)를 켠다. 멈출 때 디스크를 스냅숏하고,
 * 같은 이름으로 다시 켜면 그 디스크로 이어 간다.
 *
 * ⚠ **자격은 서버에만 있다.** Vercel 에서는 함수의 OIDC 토큰을 SDK 가 스스로 읽고, 로컬에서는 `VERCEL_TOKEN` · `VERCEL_TEAM_ID` · `VERCEL_PROJECT_ID` 를
 *    넘긴다. 샌드박스 안의 실행기에는 어느 것도 가지 않는다.
 * ⚠ 샌드박스는 일하지 않으면 `timeout` 뒤에 멈춘다(스냅숏이 남는다). 차례 하나가 그보다 길면 명령이 끊기므로 Workflow 의 조각 마감보다 넉넉히 둔다.
 * ⚠ 이미지는 `node24` 다. 실행기는 그 Node 로 돌고 SDK 는 그 npm 으로 깐다. 환경의 패키지(apt · pip …)를 기준 스냅숏에 까는 일은 아직 하지 않는다.
 * ⚠ 포트는 처음 세울 때만 정해진다(`ports`). 브라우저 문지기의 포트(13b) 없이 세운 자리는 `domain()` 이 없어 브라우저를 열지 못하고, 그 자리의 샌드박스를 지우고 다시 세워야 한다.
 */
const IDLE_TIMEOUT_MS = 45 * 60 * 1000;

/** 스냅숏을 몇 개 남기는지. 쉬는 자리의 저장 비용을 줄인다 */
const KEEP_SNAPSHOTS = 1;

export interface VercelSandboxOptions
{
    readonly credentials?: { readonly token: string; readonly teamId: string; readonly projectId: string };
    /** SDK 가 부를 `fetch`. 프록시 뒤에서 시험할 때만 넣는다 */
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

export const vercelSandboxes = (options: VercelSandboxOptions = {}): SandboxApi => ({
    open: async (request): Promise<SandboxMachine> =>
    {
        const sandbox = await Sandbox.getOrCreate({
            ...(options.credentials ?? {}),
            ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
            name: request.name,
            persistent: true,
            runtime: "node24",
            resources: { vcpus: request.vcpus },
            ports: [...request.ports],
            timeout: IDLE_TIMEOUT_MS,
            tags: { ...request.tags },
            keepLastSnapshots: { count: KEEP_SNAPSHOTS },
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
                const finished = await sandbox.runCommand({
                    cmd,
                    args: [...args],
                    ...(runOptions.cwd === undefined ? {} : { cwd: runOptions.cwd }),
                    ...(runOptions.env === undefined ? {} : { env: { ...runOptions.env } }),
                    ...(runOptions.sudo === true ? { sudo: true } : {}),
                });
                const [stdout, stderr] = await Promise.all([finished.stdout(), finished.stderr()]);

                return { exitCode: finished.exitCode, stdout, stderr };
            },
            spawn: async (cmd, args, spawnOptions) =>
            {
                const command = await sandbox.runCommand({ cmd, args: [...args], cwd: spawnOptions.cwd, env: { ...spawnOptions.env }, stdin: true, detached: true });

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
                await sandbox.update({ networkPolicy: policy === "allow-all" ? policy : { allow: [...policy.allow] } });
            },
            // ⚠ `domain()` 은 그 포트가 라우트에 없으면 던진다. 포트 없이 세운 옛 샌드박스는 `undefined` 로 답해 부르는 쪽이 까닭을 알린다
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
