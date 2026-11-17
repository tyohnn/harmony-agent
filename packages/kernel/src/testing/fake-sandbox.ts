import type { SandboxNetworkPolicy } from "@os-playground/agents";

import { messageQueue } from "../runner/host";
import { SANDBOX_PATHS, type RunnerBundle, type SandboxApi, type SandboxFile, type SandboxMachine, type SandboxOpenRequest } from "../runner/sandbox-port";
import type { TurnSpec } from "../runner/spec";

/**
 * 가짜 Vercel Sandbox(C-6 · 13b). 디스크와 명령을 흉내 내고, 실행한 실행기는 받은 줄을 적어 두며 시험이 줄을 내보낸다.
 * 실행기 어댑터(`runner/sandbox.test.ts`)와 자리의 브라우저(`runner/sandbox-browser.test.ts`)가 함께 쓴다.
 */
export const bundle = (hash = "번들-1"): RunnerBundle => ({ code: new TextEncoder().encode("// runner"), hash, sdk: "0.3.318" });

export const spec = (overrides: Partial<TurnSpec> = {}): TurnSpec => ({
    cwd: "/srv/seats/d1/project-p1/work",
    prompt: { text: "안녕", images: [] },
    model: "claude-sonnet-4-5",
    effort: "low",
    permissionMode: "default",
    settings: {},
    appendSystemPrompt: "",
    allowedTools: [],
    disallowedTools: [],
    mcpServers: {},
    plugins: [],
    ...overrides,
});

/** 가짜 샌드박스. 이름마다 디스크 하나이고, 실행한 실행기는 받은 줄을 적어 두며 시험이 줄을 내보낸다 */
export const fakeSandboxes = (): {
    readonly api: SandboxApi;
    readonly opened: Array<SandboxOpenRequest>;
    readonly disks: Map<string, Map<string, string>>;
    readonly runs: Array<{ readonly name: string; readonly cmd: string; readonly args: ReadonlyArray<string>; readonly sudo: boolean; readonly cwd?: string; readonly user?: string }>;
    readonly policies: Array<SandboxNetworkPolicy>;
    /** 명령(`run …`, 다른 사용자면 `run[사용자] …`)과 정책 걸기(`network …`)를 일어난 차례대로 */
    readonly steps: Array<string>;
    /** 명령의 답을 정한다. 정하지 않은 명령은 0 으로 끝난다 */
    answer: (cmd: string, args: ReadonlyArray<string>) => { readonly exitCode: number; readonly stdout?: string; readonly stderr?: string } | undefined;
    /** 포트가 있는 샌드박스의 공개 주소. `undefined` 면 포트 없이 세운 옛 샌드박스를 흉내 낸다 */
    domain: string | undefined;
    readonly spawned: Array<{ readonly name: string; readonly user?: string; readonly env: Readonly<Record<string, string>>; readonly cwd: string; readonly input: Array<string>; readonly emit: (line: string) => void; readonly exit: () => void; closed: boolean; killed: boolean }>;
} =>
{
    const opened: Array<SandboxOpenRequest> = [];
    const disks = new Map<string, Map<string, string>>();
    const runs: ReturnType<typeof fakeSandboxes>["runs"] = [];
    const policies: Array<SandboxNetworkPolicy> = [];
    const steps: Array<string> = [];
    const spawned: ReturnType<typeof fakeSandboxes>["spawned"] = [];
    const decoder = new TextDecoder();
    const fake = { answer: (): undefined => undefined, domain: "https://gate-abc.vercel.run" } as { answer: ReturnType<typeof fakeSandboxes>["answer"]; domain: string | undefined };

    const api: SandboxApi = {
        open: async (request) =>
        {
            opened.push(request);

            const disk = disks.get(request.name) ?? new Map<string, string>();

            disks.set(request.name, disk);

            const machine: SandboxMachine = {
                name: request.name,
                readFile: async (path) => disk.get(path),
                writeFiles: async (files: ReadonlyArray<SandboxFile>) =>
                {
                    for (const file of files)
                    {
                        disk.set(file.path, decoder.decode(file.content));
                    }
                },
                run: async (cmd, args, options) =>
                {
                    steps.push(`run${options.user === undefined ? "" : `[${options.user}]`} ${cmd} ${args.join(" ")}`);
                    runs.push({ name: request.name, cmd, args, sudo: options.sudo === true, ...(options.cwd === undefined ? {} : { cwd: options.cwd }), ...(options.user === undefined ? {} : { user: options.user }) });

                    // ⚠ 작업 폴더를 펼치는 git 은 HEAD 를 남긴다
                    if (cmd === "bash" && args.join(" ").includes("git init"))
                    {
                        disk.set(`${SANDBOX_PATHS.work}/.git/HEAD`, "ref: refs/heads/main");
                    }

                    const answered = fake.answer(cmd, args);

                    return { exitCode: answered?.exitCode ?? 0, stdout: answered?.stdout ?? "", stderr: answered?.stderr ?? "" };
                },
                spawn: async (_cmd, _args, options) =>
                {
                    const output = messageQueue<{ readonly stream: "stdout" | "stderr"; readonly data: string }>();
                    const entry = {
                        name: request.name,
                        ...(options.user === undefined ? {} : { user: options.user }),
                        env: options.env,
                        cwd: options.cwd,
                        input: [] as Array<string>,
                        emit: (line: string) => output.push({ stream: "stdout", data: line }),
                        exit: () => output.end(),
                        closed: false,
                        killed: false,
                    };

                    spawned.push(entry);

                    return {
                        output: output.items,
                        write: async (data) =>
                        {
                            entry.input.push(data);
                        },
                        closeInput: async () =>
                        {
                            entry.closed = true;
                        },
                        kill: async () =>
                        {
                            entry.killed = true;
                        },
                    };
                },
                setNetwork: async (policy) =>
                {
                    policies.push(policy);
                    steps.push(`network ${policy === "allow-all" ? "*" : policy.allow.join(",")}`);
                },
                domain: () => fake.domain,
            };

            return machine;
        },
    };

    return {
        api,
        opened,
        disks,
        runs,
        policies,
        steps,
        spawned,
        get answer()
        {
            return fake.answer;
        },
        set answer(value)
        {
            fake.answer = value;
        },
        get domain()
        {
            return fake.domain;
        },
        set domain(value)
        {
            fake.domain = value;
        },
    };
};

export const sample = (): ReadonlyArray<SandboxFile> => [{ path: "README.md", content: new TextEncoder().encode("# 본보기") }];

export const optionsWith = (fake: ReturnType<typeof fakeSandboxes>, current: () => RunnerBundle = () => bundle()) =>
    ({ api: fake.api, bundle: current, sample, prefix: "os-test", required: ["os.example.com"] });

export const settle = async (): Promise<void> =>
{
    for (let round = 0; round < 20; round += 1)
    {
        await new Promise<void>((resolve) => setImmediate(resolve));
    }
};

