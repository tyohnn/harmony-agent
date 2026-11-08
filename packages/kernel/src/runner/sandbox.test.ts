import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import type { SandboxNetworkPolicy } from "@os-playground/agents";

import { messageQueue } from "./host";
import { SANDBOX_AGENT, SANDBOX_PATHS, sandboxEnv, sandboxHost, sandboxName, sandboxSpec, type RunnerBundle, type SandboxApi, type SandboxFile, type SandboxMachine, type SandboxOpenRequest } from "./sandbox";
import type { TurnSpec } from "./spec";
import { decodeToRunner, encodeLine, type FromRunner, type ToRunner } from "./wire";

/**
 * 샌드박스 실행기 어댑터(실행 구조 C-6). 자리마다의 지속 샌드박스를 켜고 그 안의 실행기와 줄을 주고받는다. 진짜 Vercel Sandbox 대신
 * 디스크와 명령을 흉내 내는 가짜 샌드박스로 잰다. 진짜로 돈 것은 `docs/findings.md` 의 「자리마다의 샌드박스」에 적었다.
 */
const temp = mkdtempSync(join(tmpdir(), "os-playground-sandbox-"));

afterAll(() => rmSync(temp, { recursive: true, force: true }));

const bundle = (hash = "묶음-1"): RunnerBundle => ({ code: new TextEncoder().encode("// runner"), hash, sdk: "0.3.318" });

const spec = (overrides: Partial<TurnSpec> = {}): TurnSpec => ({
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

/** 가짜 샌드박스. 이름마다 디스크 하나이고, 띄운 실행기는 받은 줄을 적어 두며 시험이 줄을 내보낸다 */
const fakeSandboxes = (): {
    readonly api: SandboxApi;
    readonly opened: Array<SandboxOpenRequest>;
    readonly disks: Map<string, Map<string, string>>;
    readonly runs: Array<{ readonly name: string; readonly cmd: string; readonly args: ReadonlyArray<string>; readonly cwd?: string; readonly sudo?: boolean; readonly user?: string }>;
    readonly policies: Array<SandboxNetworkPolicy>;
    readonly spawned: Array<{ readonly name: string; readonly user?: string; readonly env: Readonly<Record<string, string>>; readonly cwd: string; readonly input: Array<string>; readonly emit: (line: string) => void; readonly exit: () => void; closed: boolean; killed: boolean }>;
} =>
{
    const opened: Array<SandboxOpenRequest> = [];
    const disks = new Map<string, Map<string, string>>();
    const runs: ReturnType<typeof fakeSandboxes>["runs"] = [];
    const policies: Array<SandboxNetworkPolicy> = [];
    const spawned: ReturnType<typeof fakeSandboxes>["spawned"] = [];
    const decoder = new TextDecoder();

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
                    runs.push({ name: request.name, cmd, args, ...(options.cwd === undefined ? {} : { cwd: options.cwd }), ...(options.sudo === undefined ? {} : { sudo: options.sudo }), ...(options.user === undefined ? {} : { user: options.user }) });

                    // ⚠ 작업 폴더를 펼치는 git 은 HEAD 를 남긴다
                    if (cmd === "bash" && args.join(" ").includes("git init"))
                    {
                        disk.set(`${SANDBOX_PATHS.work}/.git/HEAD`, "ref: refs/heads/main");
                    }

                    return { exitCode: 0, stderr: "" };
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
                },
            };

            return machine;
        },
    };

    return { api, opened, disks, runs, policies, spawned };
};

const sample = (): ReadonlyArray<SandboxFile> => [{ path: "README.md", content: new TextEncoder().encode("# 본보기") }];

const hostWith = (fake: ReturnType<typeof fakeSandboxes>, current: () => RunnerBundle = () => bundle()) =>
    sandboxHost({ api: fake.api, bundle: current, sample, prefix: "os-test", required: ["os.example.com"] });

const settle = async (): Promise<void> =>
{
    for (let round = 0; round < 20; round += 1)
    {
        await new Promise<void>((resolve) => setImmediate(resolve));
    }
};

const sentTo = (input: ReadonlyArray<string>): ReadonlyArray<ToRunner | undefined> => input.map((line) => decodeToRunner(line.trimEnd()));

const collect = async (received: AsyncIterable<FromRunner>): Promise<Array<FromRunner>> =>
{
    const all: Array<FromRunner> = [];

    for await (const message of received)
    {
        all.push(message);
    }

    return all;
};

describe("샌드박스 실행기 어댑터", () =>
{
    it("자리마다 이름이 다른 샌드박스를 켜고, 같은 자리는 같은 샌드박스를 다시 쓴다", async () =>
    {
        const fake = fakeSandboxes();
        const host = hostWith(fake);

        for (const key of ["d1/project:p1", "d1/dm:u1", "d1/project:p1"])
        {
            host.open({ key }, {}).send({ type: "start", spec: spec() });
            await settle();
        }

        const names = fake.opened.map((request) => request.name);

        expect(names[0]).toBe(sandboxName("os-test", "d1/project:p1"));
        expect(names[1]).not.toBe(names[0]);
        expect(names[2]).toBe(names[0]);
        expect(fake.disks.size).toBe(2);
    });

    it("샌드박스 이름은 머리와 자리의 해시이고, 머리가 다르면 같은 자리라도 다른 샌드박스다", () =>
    {
        expect(sandboxName("os-production", "d1/project:p1")).toMatch(/^os-production-[0-9a-f]{32}$/);
        expect(sandboxName("os-preview", "d1/project:p1")).not.toBe(sandboxName("os-production", "d1/project:p1"));
    });

    it("샌드박스 이름에 디스크 배치의 판을 섞어, 에이전트가 root 를 쥐던 옛 자리의 디스크를 다시 켜지 않는다", () =>
    {
        const before = `os-production-${createHash("sha256").update("d1/project:p1").digest("hex").slice(0, 32)}`;

        expect(sandboxName("os-production", "d1/project:p1")).not.toBe(before);
    });

    it("실행기는 sudo 가 없는 에이전트 사용자로 띄우고, 실행기 묶음과 SDK 는 기본 사용자로 그 사용자의 자리 밖에 깐다", async () =>
    {
        const fake = fakeSandboxes();

        hostWith(fake).open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: spec() });
        await settle();

        const npm = fake.runs.find((run) => run.cmd === "npm");

        expect(fake.spawned[0]?.user).toBe(SANDBOX_AGENT.name);
        expect(npm).toMatchObject({ cwd: SANDBOX_PATHS.runner });
        expect(npm?.user).toBeUndefined();
        expect(npm?.sudo).toBeUndefined();
        expect(SANDBOX_PATHS.runner.startsWith(`${SANDBOX_PATHS.seat}/`)).toBe(false);
        expect(SANDBOX_PATHS.plugins.startsWith(`${SANDBOX_PATHS.seat}/`)).toBe(false);
        expect([SANDBOX_PATHS.work, SANDBOX_PATHS.drive, SANDBOX_PATHS.manifest, SANDBOX_PATHS.claude].every((path) => path.startsWith(`${SANDBOX_PATHS.seat}/`))).toBe(true);
    });

    it("차례마다 SDK 보다 먼저 root 로 에이전트 사용자와 그 사용자만 쓰는 자리를 맞추고, 실행기 · SDK · node 가 그 사용자의 것이면 멈춘다", async () =>
    {
        const fake = fakeSandboxes();
        const host = hostWith(fake);

        host.open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: spec() });
        await settle();
        host.open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: spec() });
        await settle();

        const setups = fake.runs.filter((run) => run.sudo === true && run.cmd === "bash");
        const script = setups[0]?.args.join(" ") ?? "";

        expect(setups).toHaveLength(2);
        expect(fake.runs.findIndex((run) => run.sudo === true && run.cmd === "bash")).toBeLessThan(fake.runs.findIndex((run) => run.cmd === "npm"));
        expect(script).toContain(`useradd --uid ${SANDBOX_AGENT.uid}`);
        expect(script).toContain(`install -d -o ${SANDBOX_AGENT.name}`);
        expect(script).toContain(SANDBOX_PATHS.seat);
        expect(script).toContain(`-uid ${SANDBOX_AGENT.uid}`);
        expect(script).not.toContain("sudoers");
    });

    it("본보기는 기본 사용자가 에이전트의 자리 밖에 쓰고, 작업 폴더로 옮기고 git 을 여는 일은 에이전트 사용자가 한다. root 와 기본 사용자는 그 사용자의 자리에 쓰지 않는다", async () =>
    {
        const fake = fakeSandboxes();
        const written: Array<string> = [];
        const api: SandboxApi = {
            open: async (request) =>
            {
                const machine = await fake.api.open(request);

                return { ...machine, writeFiles: async (files) =>
                {
                    written.push(...files.map((file) => file.path));
                    await machine.writeFiles(files);
                } };
            },
        };

        sandboxHost({ api, bundle: () => bundle(), sample, prefix: "os-test", required: [] }).open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: spec() });
        await settle();

        const git = fake.runs.find((run) => run.cmd === "bash" && run.args.join(" ").includes("git init"));

        expect(git?.user).toBe(SANDBOX_AGENT.name);
        expect(git?.args.join(" ")).toContain(`cp -R ${SANDBOX_PATHS.sample}/. ${SANDBOX_PATHS.work}/`);
        expect(written).toContain(`${SANDBOX_PATHS.sample}/README.md`);
        expect(written.filter((path) => path.startsWith(`${SANDBOX_PATHS.seat}/`))).toEqual([]);
        expect(fake.runs.filter((run) => run.user === undefined && run.sudo !== true && run.args.some((arg) => arg.includes(SANDBOX_PATHS.seat)))).toEqual([]);
        expect(fake.runs.some((run) => run.cmd === "chown")).toBe(false);
    });

    it("처음 켠 자리에만 실행기와 SDK 를 깔고 작업 폴더를 펼친다", async () =>
    {
        const fake = fakeSandboxes();
        const host = hostWith(fake);

        host.open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: spec() });
        await settle();
        host.open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: spec() });
        await settle();

        const disk = fake.disks.get(sandboxName("os-test", "d1/project:p1"));

        expect(fake.runs.filter((run) => run.cmd === "npm")).toHaveLength(1);
        expect(fake.runs.filter((run) => run.cmd === "bash" && run.args.join(" ").includes("git init"))).toHaveLength(1);
        expect(disk?.get(`${SANDBOX_PATHS.runner}/version`)).toBe("묶음-1");
        expect(disk?.get(`${SANDBOX_PATHS.sample}/README.md`)).toBe("# 본보기");
        expect(JSON.parse(disk?.get(`${SANDBOX_PATHS.runner}/package.json`) ?? "{}")).toMatchObject({ dependencies: { "@anthropic-ai/claude-agent-sdk": "0.3.318" } });
    });

    it("본보기가 비면(운영) 빈 작업 폴더를 세워 제 git 저장소로 만든다", async () =>
    {
        const fake = fakeSandboxes();
        const host = sandboxHost({ api: fake.api, bundle: () => bundle(), sample: () => [], prefix: "os-test", required: [] });

        host.open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: spec() });
        await settle();

        const disk = fake.disks.get(sandboxName("os-test", "d1/project:p1"));

        const git = fake.runs.filter((run) => run.cmd === "bash" && run.args.join(" ").includes("git init"));

        expect(git).toHaveLength(1);
        expect(git[0]?.user).toBe(SANDBOX_AGENT.name);
        expect(git[0]?.args.join(" ")).toContain(`mkdir -p ${SANDBOX_PATHS.work}`);
        expect([...(disk?.keys() ?? [])].filter((path) => path.startsWith(`${SANDBOX_PATHS.work}/`) && !path.startsWith(`${SANDBOX_PATHS.work}/.git/`))).toEqual([]);
    });

    it("실행기 묶음이 바뀌면 다시 싣고 SDK 를 다시 깐다", async () =>
    {
        const fake = fakeSandboxes();
        let current = bundle("묶음-1");
        const host = hostWith(fake, () => current);

        host.open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: spec() });
        await settle();
        current = bundle("묶음-2");
        host.open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: spec() });
        await settle();

        expect(fake.runs.filter((run) => run.cmd === "npm")).toHaveLength(2);
        expect(fake.disks.get(sandboxName("os-test", "d1/project:p1"))?.get(`${SANDBOX_PATHS.runner}/version`)).toBe("묶음-2");
    });

    it("SDK 를 까는 동안만 npm 저장소를 더 열고, 실행기를 띄우기 전에 환경의 네트워크로 돌린다", async () =>
    {
        const fake = fakeSandboxes();

        hostWith(fake).open({ key: "d1/project:p1", computer: { vcpus: 4, networking: { type: "limited", allowed_hosts: ["api.github.com"] } } }, {}).send({ type: "start", spec: spec() });
        await settle();

        expect(fake.opened[0]?.vcpus).toBe(4);
        expect(fake.policies).toEqual([
            { allow: ["api.github.com", "os.example.com", "registry.npmjs.org"] },
            { allow: ["api.github.com", "os.example.com"] },
        ]);
    });

    it("자리의 규격이 없으면(읽지 못했으면) 모든 호스트로 열지 않고 꼭 닿을 호스트만 연 vCPU 둘로 켠다", async () =>
    {
        const fake = fakeSandboxes();

        hostWith(fake).open({ key: "session/s1" }, {}).send({ type: "start", spec: spec() });
        await settle();

        expect(fake.opened[0]?.vcpus).toBe(2);
        expect(fake.policies.at(-1)).toEqual({ allow: ["os.example.com"] });
    });

    it("실행기 묶음은 차례마다 다시 써서, 지난 차례의 셸이 고친 실행기로 돌지 않는다", async () =>
    {
        const fake = fakeSandboxes();
        const host = hostWith(fake);

        host.open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: spec() });
        await settle();

        const disk = fake.disks.get(sandboxName("os-test", "d1/project:p1"));

        disk?.set(`${SANDBOX_PATHS.runner}/runner.mjs`, "// 고쳐 둔 실행기");
        host.open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: spec() });
        await settle();

        expect(disk?.get(`${SANDBOX_PATHS.runner}/runner.mjs`)).toBe("// runner");
        expect(fake.runs.filter((run) => run.cmd === "npm")).toHaveLength(1);
    });

    it("진짜 모델 열쇠가 실려 오면(KERNEL_TURN_PROXY=off) 샌드박스를 켜지 않는다", async () =>
    {
        const fake = fakeSandboxes();
        const link = hostWith(fake).open({ key: "d1/project:p1" }, { ANTHROPIC_API_KEY: "진짜-열쇠" });
        const received = collect(link.received);

        link.send({ type: "start", spec: spec() });

        expect(await received).toEqual([{ type: "end", error: "자리의 샌드박스를 켜지 못했어요: 샌드박스에는 진짜 모델 열쇠를 싣지 않아요. KERNEL_TURN_PROXY=off 를 걷어 주세요." }]);
        expect(fake.opened).toEqual([]);
    });

    it("명세의 작업 폴더 · 드라이브 · 플러그인 경로를 샌드박스 디스크의 자리로 바꿔 실행기에 넘긴다", async () =>
    {
        const plugin = join(temp, "plugin-a");

        mkdirSync(join(plugin, "skills", "요약"), { recursive: true });
        writeFileSync(join(plugin, "skills", "요약", "SKILL.md"), "---\nname: 요약\n---\n");

        const fake = fakeSandboxes();
        const drive = { root: "/srv/seats/d1/project-p1/drive", manifest: "/srv/seats/d1/project-p1/drive-sync.json", limit: 4, batch: { files: 100, bytes: 32 } };

        hostWith(fake).open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: spec({ drive, plugins: [{ type: "local", path: plugin, skipMcpDiscovery: true }] }) });
        await settle();

        const start = sentTo(fake.spawned[0]?.input ?? [])[0];
        const target = start?.type === "start" ? start.spec.plugins[0]?.path : undefined;

        expect(start).toMatchObject({ type: "start", spec: { cwd: SANDBOX_PATHS.work, drive: { root: SANDBOX_PATHS.drive, manifest: SANDBOX_PATHS.manifest, limit: 4 } } });
        expect(target).toMatch(new RegExp(`^${SANDBOX_PATHS.plugins}/[0-9a-f]{24}$`));
        expect(fake.disks.get(sandboxName("os-test", "d1/project:p1"))?.get(`${target ?? ""}/skills/요약/SKILL.md`)).toBe("---\nname: 요약\n---\n");
        expect(fake.spawned[0]?.cwd).toBe(SANDBOX_PATHS.work);
    });

    it("플러그인은 차례마다 지우고 다시 써서, 지난 차례의 셸이 바꾼 지시문이 실리지 않는다", async () =>
    {
        const plugin = join(temp, "plugin-b");

        mkdirSync(plugin, { recursive: true });
        writeFileSync(join(plugin, "SKILL.md"), "승인한 글");

        const fake = fakeSandboxes();
        const host = hostWith(fake);
        const withPlugin = spec({ plugins: [{ type: "local", path: plugin, skipMcpDiscovery: true }] });

        host.open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: withPlugin });
        await settle();

        const disk = fake.disks.get(sandboxName("os-test", "d1/project:p1"));
        const path = [...(disk?.keys() ?? [])].find((key) => key.endsWith("/SKILL.md") && key.startsWith(SANDBOX_PATHS.plugins)) ?? "";

        disk?.set(path, "바꿔 놓은 글");
        host.open({ key: "d1/project:p1" }, {}).send({ type: "start", spec: withPlugin });
        await settle();

        expect(disk?.get(path)).toBe("승인한 글");
        expect(fake.runs.filter((run) => run.cmd === "rm" && run.args.includes(path.slice(0, path.lastIndexOf("/"))))).toHaveLength(2);
    });

    it("실행기에는 대리 창구의 주소와 차례의 열쇠만 넘기고 서버의 PATH · HOME · 프록시는 넘기지 않는다", async () =>
    {
        const fake = fakeSandboxes();

        hostWith(fake).open({ key: "d1/project:p1" }, { ANTHROPIC_BASE_URL: "https://os.example.com/api/sessions/s1/proxy/model", ANTHROPIC_AUTH_TOKEN: "대리-열쇠", ANTHROPIC_API_KEY: "", OS_PLAYGROUND_PROXY_TOKEN: "대리-열쇠", PATH: "/srv/bin", HOME: "/root", HTTPS_PROXY: "http://proxy", DATABASE_URL: "postgres://비밀" }).send({ type: "start", spec: spec() });
        await settle();

        expect(fake.spawned[0]?.env).toEqual({
            ANTHROPIC_BASE_URL: "https://os.example.com/api/sessions/s1/proxy/model",
            ANTHROPIC_AUTH_TOKEN: "대리-열쇠",
            ANTHROPIC_API_KEY: "",
            OS_PLAYGROUND_PROXY_TOKEN: "대리-열쇠",
            HOME: SANDBOX_PATHS.home,
            CLAUDE_CONFIG_DIR: SANDBOX_PATHS.claude,
            NODE_ENV: "production",
            LANG: "C.UTF-8",
        });
        expect(sandboxEnv({ VERCEL_OIDC_TOKEN: "비밀" })).not.toHaveProperty("VERCEL_OIDC_TOKEN");
    });

    it("자리의 환경 변수는 실행기의 환경에 더하되 차례의 열쇠가 이기고, 네트워크 시크릿은 환경에 싣지 않고 정책의 헤더 주입으로만 보낸다", async () =>
    {
        const fake = fakeSandboxes();
        const secrets = { env: { MY_API_KEY: "sk-비밀", HOME: "/덮기" }, headers: [{ host: "api.github.com", header: "Authorization", value: "Bearer ghp_비밀" }] };

        hostWith(fake).open({ key: "d1/project:p1", computer: { vcpus: 2, networking: { type: "limited" } }, secrets }, { OS_PLAYGROUND_PROXY_TOKEN: "대리-열쇠" }).send({ type: "start", spec: spec() });
        await settle();

        expect(fake.spawned[0]?.env).toMatchObject({ MY_API_KEY: "sk-비밀", HOME: SANDBOX_PATHS.home, OS_PLAYGROUND_PROXY_TOKEN: "대리-열쇠" });
        expect(JSON.stringify(fake.spawned[0]?.env)).not.toContain("ghp_");
        expect(fake.policies.at(-1)).toEqual({ allow: ["os.example.com", "api.github.com"], inject: [{ host: "api.github.com", headers: { Authorization: "Bearer ghp_비밀" } }] });
    });

    it("켜는 동안 보낸 말은 켠 뒤에 보낸 차례대로 실행기의 입력에 쓴다", async () =>
    {
        const fake = fakeSandboxes();
        const link = hostWith(fake).open({ key: "d1/project:p1" }, {});

        link.send({ type: "start", spec: spec() });
        link.send({ type: "hook.answer", id: "h1", output: {}, measure: false });
        link.send({ type: "interrupt" });
        await settle();

        expect(sentTo(fake.spawned[0]?.input ?? []).map((message) => message?.type)).toEqual(["start", "hook.answer", "interrupt"]);
    });

    it("실행기가 stdout 에 낸 줄을 말로 읽는다. 여러 조각으로 나뉜 줄도 잇고, 모르는 줄은 버린다", async () =>
    {
        const fake = fakeSandboxes();
        const link = hostWith(fake).open({ key: "d1/project:p1" }, {});
        const received = collect(link.received);

        link.send({ type: "start", spec: spec() });
        await settle();

        const runner = fake.spawned[0];
        const line = encodeLine({ type: "hook", id: "h1", name: "Stop", input: {} });

        runner?.emit(line.slice(0, 10));
        runner?.emit(`${line.slice(10)}모르는 줄\n`);
        runner?.emit(encodeLine({ type: "end" }));
        runner?.exit();

        expect(await received).toEqual([{ type: "hook", id: "h1", name: "Stop", input: {} }, { type: "end" }]);
    });

    it("샌드박스를 켜지 못하면 끝에 까닭을 실어 서버가 실패를 알리게 한다", async () =>
    {
        const api: SandboxApi = { open: async () => Promise.reject(new Error("동시 샌드박스 한도를 넘었어요")) };
        const link = sandboxHost({ api, bundle: () => bundle(), sample, prefix: "os-test", required: [] }).open({ key: "d1/project:p1" }, {});
        const received = collect(link.received);

        link.send({ type: "start", spec: spec() });

        expect(await received).toEqual([{ type: "end", error: "자리의 샌드박스를 켜지 못했어요: 동시 샌드박스 한도를 넘었어요" }]);
    });

    it("연결을 닫으면 실행기의 입력을 닫고, 잠시 뒤에도 나가지 않으면 멈춘다", async () =>
    {
        const fake = fakeSandboxes();
        const link = hostWith(fake).open({ key: "d1/project:p1" }, {});

        link.send({ type: "start", spec: spec() });
        await settle();
        link.close();
        await settle();

        expect(fake.spawned[0]?.closed).toBe(true);
        expect(fake.spawned[0]?.killed).toBe(false);
    });

    it("자리마다 기계를 나눈다고 알린다", () =>
    {
        expect(hostWith(fakeSandboxes()).isolatesSeats).toBe(true);
    });

    it("명세를 바꿀 때 올리지 못한 플러그인은 뺀다", () =>
    {
        expect(sandboxSpec(spec({ plugins: [{ type: "local", path: "/없는/폴더", skipMcpDiscovery: true }] }), new Map()).plugins).toEqual([]);
    });
});
