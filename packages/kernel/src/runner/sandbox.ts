import { createHash } from "node:crypto";

import { hostOfUrl, sandboxNetworkPolicy, type Networking, type SandboxNetworkPolicy } from "@os-playground/agents";

import { GATE_PORT, STREAM_PORT } from "./browser-gate";
import { ensureAgent, ensureRunner, ensureWork, frozenWhileWidened } from "./sandbox-install";
import { DESKTOP_ENV, ensureDesktop, startDesktop } from "./sandbox-desktop";
import { ensurePlugins } from "./sandbox-plugins";
import { SANDBOX_AGENT, SANDBOX_PATHS, type RunnerBundle, type SandboxApi, type SandboxFile, type SandboxMachine, type SandboxOpenRequest, type SandboxProcess } from "./sandbox-port";
import { messageQueue, withSeatEnv, type RunnerHost, type RunnerLink, type RunnerSeat } from "./host";
import { SAMPLE_MESSAGE } from "../workspace";
import type { TurnSpec } from "./spec";
import { decodeFromRunner, encodeLine, type FromRunner, type ToRunner } from "./wire";

/**
 * 샌드박스 실행기 어댑터(실행 구조 C-6). 고용한 에이전트 × 자리마다 지속 샌드박스 하나를 켜고, 그 안에서 실행기(`runner.mjs`)와 Agent SDK 를 실행한다.
 * 자리 사이를 기계로 나눠, 공개 채널의 턴이 셸로 DM · 비공개 자리의 디스크를 읽지 못하게 하려는 것이다
 * (`docs/decisions/2026-11-06-에이전트는-자리마다의-샌드박스-안에서-실행되고-서버가-조합하고-지킨다.md` 3번).
 *
 * ⚠ **연결은 샌드박스의 명령 하나의 stdin · stdout 이다.** 서버가 Vercel Sandbox API 로 실행기를 띄우고(`stdin` 을 연 detached 명령), 말 한 줄을
 *    stdin 에 쓰고 stdout 의 줄을 말로 읽는다. 실행기는 서버로 나가는 연결을 맺지 않으므로 샌드박스에 연결의 자격이 없다. 자식 프로세스 어댑터
 *    (`local.ts`)와 같은 줄을 그대로 옮긴다.
 * ⚠ **샌드박스의 환경에는 턴의 키만 준다**(`sandboxEnv`). 서버가 넘긴 환경에서 `ANTHROPIC_*`(대리 창구의 주소와 대리 키)와 `OS_PLAYGROUND_*` 만
 *    선택하고, 서버의 PATH · HOME · 프록시 · 인증서는 넘기지 않는다. 샌드박스의 것을 쓴다.
 * ⚠ **명세의 경로를 샌드박스 디스크의 자리로 바꾼다**(`sandboxSpec`). 서버가 조합한 명세의 작업 폴더 · 드라이브 · 플러그인은 서버 디스크의 경로다.
 *    작업 폴더는 `/vercel/sandbox/seat/work`, 드라이브는 `/vercel/sandbox/seat/drive`, 플러그인은 서버가 올린 `/vercel/sandbox/.plugins/<해시>` 다.
 * ⚠ **처음 켠 자리에는 실행기와 SDK 를 깔고 작업 폴더를 펼친다.** 지속 샌드박스라 멈췄다 켜도 디스크가 이어진다. 묶음의 해시가 바뀌면 다시 싣는다.
 *    SDK 를 깔 때만 npm 저장소를 잠시 더 연다.
 * ⚠ **실행기 · SDK · 도구는 sudo 가 없는 에이전트 사용자(`SANDBOX_AGENT`)로 실행된다**(Vercel 보안 리뷰 #32). 샌드박스의 기본 사용자(`SANDBOX_DEFAULT_USER`)는
 *    암호 없이 sudo 를 쓰므로, 그 사용자로 셸을 실행하면 지난 턴이 SDK · node · 이 어댑터가 믿는 표시까지 무엇이든 고쳐 다음 사람의 턴을 가로챈다.
 *    실행기 묶음 · SDK(`.runner`) · 플러그인(`.plugins`)은 기본 사용자가 깔아 에이전트 사용자가 고치지 못하고, 에이전트 사용자가 쓰는 자리는 `seat` 밑뿐이다.
 *    그래서 `.runner/version` 표시를 믿어도 된다. ⚠ 이미지의 사용자 uid 와 겹치지 않게 `createUser`(다음 uid 를 선택한다)를 쓰지 않고 uid 를 정해 만든다.
 * ⚠ 네트워크는 고용한 에이전트가 가리키는 환경의 `networking` 을 따른다(`sandboxNetworkPolicy`). 대리 창구(서버)와 드라이브 바이트의 호스트는 늘 연다.
 */
/**
 * 디스크 배치의 버전. 샌드박스 이름에 섞는다. 버전 1 의 자리는 에이전트가 sudo 로 root 를 쥐던 디스크라 무엇이 고쳐져 있을지 몰라 다시 쓰지 않는다.
 * 버전 2 는 옛 런타임(Amazon Linux, 기본 사용자 `vercel-sandbox`)으로 세운 자리다. 이름 있는 샌드박스는 세울 때의 이미지로 다시 켜지므로,
 * 이미지를 바꾸려면 새 이름이 들어야 한다(2026-11-19, 사람의 결정: 옛 자리의 디스크는 잇지 않는다). 배치나 이미지를 바꾸면 올린다.
 */
const SANDBOX_LAYOUT = "3";

/** 연결을 닫은 뒤 실행기가 스스로 나가기를 기다리는 시간 */
const CLOSE_GRACE_MS = 5000;

export interface SandboxHostOptions
{
    readonly api: SandboxApi;
    /** 실행기 묶음. 처음 여는 자리에서 읽는다 */
    readonly bundle: () => RunnerBundle;
    /** 처음 여는 자리의 작업 폴더에 펼칠 본보기 저장소의 파일 */
    readonly sample: () => ReadonlyArray<SandboxFile>;
    /** 샌드박스 이름의 머리. 같은 Vercel 프로젝트를 쓰는 환경(로컬 · 미리 보기 · 프로덕션)이 서로의 자리를 켜지 않게 한다 */
    readonly prefix: string;
    /** 실행기가 꼭 닿아야 하는 호스트(서버의 대리 창구 · 바이트 저장소) */
    readonly required: ReadonlyArray<string>;
}

/** 자리의 샌드박스 이름. 디스크 배치의 버전과 자리의 이름(`<고용한 에이전트>/<자리>`)을 해시해 Vercel 의 이름 규칙에 맞춘다 */
export const sandboxName = (prefix: string, seat: string): string =>
    `${prefix}-${createHash("sha256").update(`layout-${SANDBOX_LAYOUT}\0${seat}`).digest("hex").slice(0, 32)}`;

/** agent-browser 의 데몬이 처음 뜰 때 읽는 환경(13b). 실행기(에이전트)와 서버(사람의 사이드 패널)가 같은 값으로 호출해야 같은 데몬 · 프로필이다 */
/** agent-browser 가 Chromium 을 받는 기본 사용자의 자리와, 데몬이 띄울 실행 파일(받은 버전을 가리키는 링크) */
export const BROWSER_INSTALL_HOME = `${SANDBOX_PATHS.browser}/home`;

export const BROWSER_EXECUTABLE = `${SANDBOX_PATHS.browser}/chrome`;

export const BROWSER_DAEMON_ENV: Readonly<Record<string, string>> = {
    AGENT_BROWSER_EXECUTABLE_PATH: BROWSER_EXECUTABLE,
    AGENT_BROWSER_PROFILE: SANDBOX_PATHS.browserProfile,
    AGENT_BROWSER_STREAM_PORT: String(STREAM_PORT),
};

/** 샌드박스의 환경. 턴의 키(`ANTHROPIC_*` · `OS_PLAYGROUND_*`)만 선택하고 샌드박스의 자리를 더한다 */
export const sandboxEnv = (env: Readonly<Record<string, string | undefined>>): Record<string, string> =>
    ({
        ...Object.fromEntries(Object.entries(env).flatMap(([name, value]): Array<[string, string]> => (/^(ANTHROPIC_|OS_PLAYGROUND_)/.test(name) && value !== undefined ? [[name, value]] : []))),
        HOME: SANDBOX_PATHS.home,
        CLAUDE_CONFIG_DIR: SANDBOX_PATHS.claude,
        NODE_ENV: "production",
        LANG: "C.UTF-8",
        // ⚠ 에이전트의 agent-browser 가 사람이 보는 것과 같은 데몬 · 프로필을 쓰게 한다(13b). 데몬이 처음 뜰 때 읽으므로 실행기의 환경에 둔다
        ...BROWSER_DAEMON_ENV,
        // 에이전트의 agent-desktop 이 자리의 화면과 접근성 버스에 붙는다(2026-11-19)
        ...DESKTOP_ENV,
    });

/** 명세의 서버 경로를 샌드박스 디스크의 자리로 바꾼다. 플러그인은 올린 자리(`plugins`: 서버 경로 → 샌드박스 경로)로, 올리지 못한 것은 뺀다 */
export const sandboxSpec = (spec: TurnSpec, plugins: ReadonlyMap<string, string>): TurnSpec => ({
    ...spec,
    cwd: SANDBOX_PATHS.work,
    plugins: spec.plugins.flatMap((plugin) =>
    {
        const target = plugins.get(plugin.path);

        return target === undefined ? [] : [{ ...plugin, path: target }];
    }),
    ...(spec.drive === undefined ? {} : { drive: { ...spec.drive, root: SANDBOX_PATHS.drive, manifest: SANDBOX_PATHS.manifest } }),
});

/** 명세에 실린 MCP 서버의 호스트. 환경이 MCP 서버를 허용하면 네트워크 정책에 더한다 */
const mcpHostsOf = (spec: TurnSpec): ReadonlyArray<string> =>
    Object.values(spec.mcpServers).flatMap((server) =>
    {
        const host = hostOfUrl(server.url);

        return host === undefined ? [] : [host];
    });

/** 자리의 샌드박스를 켜는 요청. 실행기와 브라우저(13b)가 같은 요청으로 켜야 같은 샌드박스를 다시 쓴다. 포트는 브라우저 문지기 하나다 */
export const openRequest = (name: string, seat: RunnerSeat): SandboxOpenRequest =>
    ({ name, vcpus: seat.computer?.vcpus ?? 2, tags: { app: "os-playground", seat: seat.key.slice(0, 200) }, ports: [GATE_PORT] });

/**
 * 자리마다의 지속 샌드박스에서 실행되는 실행기. 연결은 곧바로 돌려주고, 샌드박스를 켜는 동안 보낸 메시지는 켠 뒤에 보낸 차례대로 보낸다.
 *
 * ⚠ 샌드박스를 켜지 못하면 끝(`end`)에 이유를 실어 서버가 실패를 알리게 한다.
 * ⚠ 자리의 규격(`seat.computer`)이 없으면 vCPU 둘 · 꼭 닿을 호스트만 연 Limited 로 켠다. 규격을 읽지 못한 턴이 모든 호스트로 열리지 않게 한다.
 * ⚠ 진짜 모델 키(`ANTHROPIC_API_KEY`, `KERNEL_TURN_PROXY=off` 의 옛 길)가 실려 오면 켜지 않는다. 지속 디스크에 키가 남을 수 있다.
 */
export const sandboxHost = (options: SandboxHostOptions): RunnerHost => ({
    isolatesSeats: true,
    desktop: true,
    open: (seat: RunnerSeat, env): RunnerLink =>
    {
        const queue = messageQueue<FromRunner>();
        const name = sandboxName(options.prefix, seat.key);
        // ⚠ 규격이 없으면(읽지 못했으면) 열지 않고 닫는다. 실행기가 꼭 닿을 호스트만 연다
        const networking: Networking = seat.computer?.networking ?? { type: "limited" };
        let runner: SandboxProcess | undefined;
        let exited = false;
        let closed = false;
        let buffer = "";

        const fail = (error: unknown): void =>
        {
            const reason = error instanceof Error ? error.message : String(error);

            // ⚠ 오류 객체는 통째로 남기지 않는다. 요청 본문(네트워크 정책의 헤더 값)을 담을 수 있다
            console.error(`[kernel] 자리의 샌드박스를 켜지 못했어요(${name}): ${reason}`);
            queue.push({ type: "end", error: `자리의 샌드박스를 켜지 못했어요: ${reason}` });
            queue.end();
        };

        const readLines = (data: string): void =>
        {
            buffer += data;

            for (let index = buffer.indexOf("\n"); index >= 0; index = buffer.indexOf("\n"))
            {
                const line = buffer.slice(0, index);

                buffer = buffer.slice(index + 1);

                if (line.trim() === "")
                {
                    continue;
                }

                const message = decodeFromRunner(line);

                if (message === undefined)
                {
                    console.warn(`[kernel] 실행기가 모르는 말을 보냈어요(${name}): ${line.slice(0, 200)}`);
                    continue;
                }

                queue.push(message);
            }
        };

        /** 첫 메시지(`start`)를 받으면 샌드박스를 켜고 실행기를 띄운다 */
        const boot = async (spec: TurnSpec): Promise<SandboxProcess> =>
        {
            if ((env.ANTHROPIC_API_KEY ?? "") !== "")
            {
                throw new Error("샌드박스에는 진짜 모델 키를 싣지 않아요. KERNEL_TURN_PROXY=off 를 걷어 주세요.");
            }

            const machine = await options.api.open(openRequest(name, seat));
            // ⚠ 네트워크 시크릿은 정책의 헤더 주입으로만 간다(바깥 프록시가 붙인다). 실행기의 환경 · 명세에는 싣지 않는다
            const policy = sandboxNetworkPolicy({ networking, required: options.required, mcpHosts: mcpHostsOf(spec), secrets: seat.secrets?.headers ?? [] });

            await ensureAgent(machine);

            const installing = frozenWhileWidened(machine);
            let desktop = false;

            try
            {
                await ensureRunner(installing.machine, options.bundle(), policy);
                // ⚠ 데스크톱도 같은 설치의 잠금 안에서 깐다. 깔지 못해도 던지지 않아 턴은 실행된다
                desktop = await ensureDesktop(installing.machine, policy);
            }
            finally
            {
                // ⚠ 정책을 되돌리지 못하면 멈춘 채 둔다. 넓힌 채로 에이전트를 움직이지 않는다
                await machine.setNetwork(policy);
                await installing.thaw();
            }

            if (desktop)
            {
                await startDesktop(machine).catch((error: unknown) =>
                    console.error(`[kernel] 자리의 데스크톱을 띄우지 못했어요(${name}): ${error instanceof Error ? error.message : String(error)}`));
            }

            await ensureWork(machine, seat.seed ?? (async () => ({ files: options.sample(), message: SAMPLE_MESSAGE })));

            const plugins = await ensurePlugins(machine, spec);
            const started = await machine.spawn("node", [`${SANDBOX_PATHS.runner}/runner.mjs`], { cwd: SANDBOX_PATHS.work, env: withSeatEnv(seat, sandboxEnv(env)), user: SANDBOX_AGENT.name });

            void (async () =>
            {
                try
                {
                    for await (const chunk of started.output)
                    {
                        if (chunk.stream === "stdout")
                        {
                            readLines(chunk.data);
                        }
                        else
                        {
                            console.error(`[runner:${name}] ${chunk.data.trimEnd()}`);
                        }
                    }
                }
                catch (error)
                {
                    console.error(`[kernel] 실행기의 출력을 읽지 못했어요(${name})`, error);
                }
                finally
                {
                    exited = true;
                    queue.end();
                }
            })();

            await started.write(encodeLine({ type: "start", spec: sandboxSpec(spec, plugins) }));

            return started;
        };

        // ⚠ 말은 보낸 차례대로 하나씩 보낸다. 켜는 동안 온 말은 켠 뒤에 보낸다
        let pending: Promise<void> = Promise.resolve();

        const enqueue = (work: () => Promise<void>): void =>
        {
            pending = pending.then(work).catch((error: unknown) =>
            {
                console.error(`[kernel] 실행기에 말을 보내지 못했어요(${name})`, error);
            });
        };

        return {
            send: (message: ToRunner) =>
            {
                if (closed)
                {
                    return;
                }

                if (message.type === "start")
                {
                    pending = pending.then(async () =>
                    {
                        runner ??= await boot(message.spec);
                    }).catch(fail);

                    return;
                }

                enqueue(async () =>
                {
                    await runner?.write(encodeLine(message));
                });
            },
            received: queue.items,
            // ⚠ 입력을 닫으면 실행기는 턴을 마치고 나간다. 멈춰 서서 나가지 않으면 잠시 뒤에 끝낸다
            close: () =>
            {
                closed = true;
                queue.end();
                enqueue(async () =>
                {
                    const running = runner;

                    if (running === undefined)
                    {
                        return;
                    }

                    await running.closeInput().catch(() => undefined);

                    const timer = setTimeout(() => exited ? undefined : void running.kill().catch(() => undefined), CLOSE_GRACE_MS);

                    timer.unref();
                });
            },
        };
    },
});
