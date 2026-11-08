import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { hostOfUrl, sandboxNetworkPolicy, type Networking, type SandboxNetworkPolicy } from "@os-playground/agents";

import { GATE_PORT, STREAM_PORT } from "./browser-gate";
import { messageQueue, withSeatEnv, type RunnerHost, type RunnerLink, type RunnerSeat } from "./host";
import type { TurnSpec } from "./spec";
import { decodeFromRunner, encodeLine, type FromRunner, type ToRunner } from "./wire";

/**
 * 샌드박스 실행기 어댑터(실행 구조 C-6). 배포 × 자리마다 지속 샌드박스 하나를 켜고, 그 안에서 실행기(`runner.mjs`)와 Agent SDK 를 돌린다.
 * 자리 사이를 기계로 나눠, 공개 채널의 차례가 셸로 DM · 비공개 자리의 디스크를 읽지 못하게 하려는 것이다
 * (`docs/decisions/2026-11-06-에이전트는-자리마다의-샌드박스-안에서-돌고-서버가-조합하고-지킨다.md` 3번).
 *
 * ⚠ **연결은 샌드박스의 명령 하나의 stdin · stdout 이다.** 서버가 Vercel Sandbox API 로 실행기를 띄우고(`stdin` 을 연 detached 명령), 말 한 줄을
 *    stdin 에 쓰고 stdout 의 줄을 말로 읽는다. 실행기는 서버로 나가는 연결을 맺지 않으므로 샌드박스에 연결의 자격이 없다. 자식 프로세스 어댑터
 *    (`local.ts`)와 같은 줄을 그대로 옮긴다.
 * ⚠ **샌드박스의 환경에는 차례의 열쇠만 준다**(`sandboxEnv`). 서버가 넘긴 환경에서 `ANTHROPIC_*`(대리 창구의 주소와 대리 열쇠)와 `OS_PLAYGROUND_*` 만
 *    고르고, 서버의 PATH · HOME · 프록시 · 인증서는 넘기지 않는다. 샌드박스의 것을 쓴다.
 * ⚠ **명세의 경로를 샌드박스 디스크의 자리로 바꾼다**(`sandboxSpec`). 서버가 조합한 명세의 작업 폴더 · 드라이브 · 플러그인은 서버 디스크의 경로다.
 *    작업 폴더는 `/vercel/sandbox/seat/work`, 드라이브는 `/vercel/sandbox/seat/drive`, 플러그인은 서버가 올린 `/vercel/sandbox/.plugins/<해시>` 다.
 * ⚠ **처음 켠 자리에는 실행기와 SDK 를 깔고 작업 폴더를 펼친다.** 지속 샌드박스라 멈췄다 켜도 디스크가 이어진다. 묶음의 해시가 바뀌면 다시 싣는다.
 *    SDK 를 깔 때만 npm 저장소를 잠시 더 연다.
 * ⚠ **실행기 · SDK · 도구는 sudo 가 없는 에이전트 사용자(`SANDBOX_AGENT`)로 돈다**(Vercel 보안 리뷰 #32). 샌드박스의 기본 사용자(`vercel-sandbox`)는
 *    암호 없이 sudo 를 쓰므로, 그 사용자로 셸을 돌리면 지난 차례가 SDK · node · 이 어댑터가 믿는 표시까지 무엇이든 고쳐 다음 사람의 차례를 가로챈다.
 *    실행기 묶음 · SDK(`.runner`) · 플러그인(`.plugins`)은 기본 사용자가 깔아 에이전트 사용자가 고치지 못하고, 에이전트 사용자가 쓰는 자리는 `seat` 밑뿐이다.
 *    그래서 `.runner/version` 표시를 믿어도 된다. ⚠ 이미지의 node 는 uid 1001 의 것이라 `createUser`(다음 uid 를 고른다)를 쓰지 않고 uid 를 정해 만든다.
 * ⚠ 네트워크는 배포가 가리키는 환경의 `networking` 을 따른다(`sandboxNetworkPolicy`). 대리 창구(서버)와 드라이브 바이트의 호스트는 늘 연다.
 */
export const SANDBOX_ROOT = "/vercel/sandbox";

/** 샌드박스의 기본 사용자(`vercel-sandbox`)의 HOME. 서버가 기본 사용자로 돌리는 명령(설치 · 문지기)에 쓴다 */
export const SANDBOX_DEFAULT_HOME = "/home/vercel-sandbox";

/** 실행기 · SDK · 도구가 도는 OS 사용자. sudo 가 없고, 이미지의 어느 파일도 이 uid 의 것이 아니다 */
export const SANDBOX_AGENT = { name: "os-agent", uid: 4242 } as const;

/** 에이전트 사용자가 쓸 수 있는 자리는 `seat` 밑뿐이다. `runner` · `plugins` 는 기본 사용자의 것이라 에이전트가 고치지 못한다 */
export const SANDBOX_PATHS = {
    seat: `${SANDBOX_ROOT}/seat`,
    work: `${SANDBOX_ROOT}/seat/work`,
    drive: `${SANDBOX_ROOT}/seat/drive`,
    manifest: `${SANDBOX_ROOT}/seat/drive-sync.json`,
    claude: `${SANDBOX_ROOT}/seat/.claude`,
    runner: `${SANDBOX_ROOT}/.runner`,
    plugins: `${SANDBOX_ROOT}/.plugins`,
    /** 본보기 저장소를 잠시 펼쳐 두는 자리. 기본 사용자의 것이라 에이전트가 링크로 바꿔 놓을 수 없다 */
    sample: `${SANDBOX_ROOT}/.sample`,
    /** 브라우저(13b): agent-browser 의 설치와 보기 목록. 기본 사용자의 것이다 */
    browser: `${SANDBOX_ROOT}/.browser`,
    /** 브라우저(13b)의 프로필. 데몬이 에이전트 사용자로 돌아 그 사용자의 자리에 둔다 */
    browserProfile: `${SANDBOX_ROOT}/seat/.browser-profile`,
    home: `/home/${SANDBOX_AGENT.name}`,
} as const;

/**
 * 디스크 배치의 판. 샌드박스 이름에 섞는다. 판 1 의 자리는 에이전트가 sudo 로 root 를 쥐던 디스크라 무엇이 고쳐져 있을지 몰라 다시 쓰지 않는다.
 * 배치를 바꾸면 올린다.
 */
const SANDBOX_LAYOUT = "2";

/** 연결을 닫은 뒤 실행기가 스스로 나가기를 기다리는 시간 */
const CLOSE_GRACE_MS = 5000;

/** 플러그인 폴더 하나로 올리는 바이트의 상한. 넘으면 그 플러그인을 싣지 않는다 */
const PLUGIN_BYTES_LIMIT = 32 * 1024 * 1024;

/** 실행기 묶음(`scripts/build-runner.mjs`). `hash` 가 바뀌면 다시 싣는다 */
export interface RunnerBundle
{
    readonly code: Uint8Array;
    readonly hash: string;
    /** 샌드박스에 깔 Agent SDK 의 판 */
    readonly sdk: string;
}

export interface SandboxFile
{
    readonly path: string;
    readonly content: Uint8Array;
}

/** 샌드박스의 명령을 누구로 돌리는지. root(`sudo`)와 다른 사용자(`user`)는 함께 줄 수 없고, 둘 다 없으면 기본 사용자(`vercel-sandbox`)다 */
export type SandboxRunOptions = {
    readonly cwd?: string;
    readonly env?: Readonly<Record<string, string>>;
} & ({ readonly sudo?: true; readonly user?: undefined } | { readonly sudo?: undefined; readonly user: string });

export interface SandboxRunResult
{
    readonly exitCode: number;
    readonly stdout: string;
    readonly stderr: string;
}

/** 샌드박스에서 오래 도는 명령 하나. stdin 을 열어 둔다 */
export interface SandboxProcess
{
    readonly output: AsyncIterable<{ readonly stream: "stdout" | "stderr"; readonly data: string }>;
    readonly write: (data: string) => Promise<void>;
    readonly closeInput: () => Promise<void>;
    readonly kill: () => Promise<void>;
}

/** 켠 샌드박스 하나. 테스트는 가짜를 넣는다 */
export interface SandboxMachine
{
    readonly name: string;
    readonly readFile: (path: string) => Promise<string | undefined>;
    readonly writeFiles: (files: ReadonlyArray<SandboxFile>) => Promise<void>;
    readonly run: (cmd: string, args: ReadonlyArray<string>, options: SandboxRunOptions) => Promise<SandboxRunResult>;
    readonly spawn: (cmd: string, args: ReadonlyArray<string>, options: { readonly cwd: string; readonly env: Readonly<Record<string, string>>; readonly user?: string }) => Promise<SandboxProcess>;
    readonly setNetwork: (policy: SandboxNetworkPolicy) => Promise<void>;
    /** 켤 때 연 포트(`ports`)의 공개 주소(`https://…`). 그 포트를 열지 않고 세운 샌드박스면 `undefined` 다 */
    readonly domain: (port: number) => string | undefined;
}

export interface SandboxOpenRequest
{
    readonly name: string;
    readonly vcpus: number;
    readonly tags: Readonly<Record<string, string>>;
    /** 바깥으로 여는 포트. 브라우저 스트림의 문지기(13b) 하나뿐이다. 이름 있는 샌드박스는 처음 세울 때의 포트가 남는다 */
    readonly ports: ReadonlyArray<number>;
}

/** 샌드박스를 켜는 포트. 진짜는 `vercel-sandbox.ts` 의 `vercelSandboxes` 다 */
export interface SandboxApi
{
    /** 이름의 지속 샌드박스를 켠다. 없으면 만들고, 멈춰 있으면 스냅숏에서 이어 켠다 */
    readonly open: (request: SandboxOpenRequest) => Promise<SandboxMachine>;
}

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

/** 자리의 샌드박스 이름. 디스크 배치의 판과 자리의 이름(`<배포>/<자리>`)을 해시해 Vercel 의 이름 규칙에 맞춘다 */
export const sandboxName = (prefix: string, seat: string): string =>
    `${prefix}-${createHash("sha256").update(`layout-${SANDBOX_LAYOUT}\0${seat}`).digest("hex").slice(0, 32)}`;

/** agent-browser 의 데몬이 처음 뜰 때 읽는 환경(13b). 실행기(에이전트)와 서버(사람의 곁칸)가 같은 값으로 불러야 같은 데몬 · 프로필이다 */
export const BROWSER_DAEMON_ENV: Readonly<Record<string, string>> = {
    AGENT_BROWSER_PROFILE: SANDBOX_PATHS.browserProfile,
    AGENT_BROWSER_STREAM_PORT: String(STREAM_PORT),
};

export const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

/** 샌드박스의 환경. 차례의 열쇠(`ANTHROPIC_*` · `OS_PLAYGROUND_*`)만 고르고 샌드박스의 자리를 더한다 */
export const sandboxEnv = (env: Readonly<Record<string, string | undefined>>): Record<string, string> =>
    ({
        ...Object.fromEntries(Object.entries(env).flatMap(([name, value]): Array<[string, string]> => (/^(ANTHROPIC_|OS_PLAYGROUND_)/.test(name) && value !== undefined ? [[name, value]] : []))),
        HOME: SANDBOX_PATHS.home,
        CLAUDE_CONFIG_DIR: SANDBOX_PATHS.claude,
        NODE_ENV: "production",
        LANG: "C.UTF-8",
        // ⚠ 에이전트의 agent-browser 가 사람이 보는 것과 같은 데몬 · 프로필을 쓰게 한다(13b). 데몬이 처음 뜰 때 읽으므로 실행기의 환경에 둔다
        ...BROWSER_DAEMON_ENV,
    });

/** 플러그인 폴더의 파일들. 링크는 따라가지 않는다 */
const folderFiles = (root: string): Array<{ readonly rel: string; readonly content: Uint8Array }> =>
{
    const walk = (dir: string): Array<{ readonly rel: string; readonly content: Uint8Array }> =>
        readdirSync(dir).flatMap((name) =>
        {
            const path = join(dir, name);
            const stat = lstatSync(path);

            if (stat.isDirectory())
            {
                return walk(path);
            }

            return stat.isFile() ? [{ rel: relative(root, path).split(sep).join("/"), content: readFileSync(path) }] : [];
        });

    return walk(root);
};

/** 플러그인 폴더 하나를 샌드박스의 자리로. 올릴 파일과 그 폴더의 해시다. 너무 크면 `undefined` 다 */
export const pluginUpload = (path: string): { readonly target: string; readonly files: ReadonlyArray<SandboxFile> } | undefined =>
{
    const files = folderFiles(path).sort((a, b) => a.rel.localeCompare(b.rel));
    const bytes = files.reduce((sum, file) => sum + file.content.byteLength, 0);

    if (bytes > PLUGIN_BYTES_LIMIT)
    {
        return undefined;
    }

    const hash = files.reduce((digest, file) => digest.update(file.rel).update("\0").update(file.content).update("\0"), createHash("sha256")).digest("hex").slice(0, 24);
    const target = `${SANDBOX_PATHS.plugins}/${hash}`;

    return { target, files: files.map((file) => ({ path: `${target}/${file.rel}`, content: file.content })) };
};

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

export const NPM_REGISTRY = "registry.npmjs.org";

/** 무엇을 까는 동안만 그 호스트들을 더 연 정책 */
export const withHosts = (policy: SandboxNetworkPolicy, hosts: ReadonlyArray<string>): SandboxNetworkPolicy =>
    policy === "allow-all" ? policy : { ...policy, allow: [...new Set([...policy.allow, ...hosts])] };

/** SDK 를 까는 동안만 npm 저장소를 더 연 정책 */
const withRegistry = (policy: SandboxNetworkPolicy): SandboxNetworkPolicy => withHosts(policy, [NPM_REGISTRY]);

export const ensured = async (machine: SandboxMachine, cmd: string, args: ReadonlyArray<string>, options: SandboxRunOptions): Promise<void> =>
{
    const result = await machine.run(cmd, args, options);

    if (result.exitCode !== 0)
    {
        throw new Error(`${cmd} ${args.join(" ")} 가 ${result.exitCode} 로 끝났어요: ${result.stderr.slice(-500)}`);
    }
};

/**
 * 에이전트 사용자와 그 사용자가 쓰는 자리(`seat`)를 root 로 맞춘다. 차례마다 부르고 이미 있으면 그대로 둔다.
 *
 * ⚠ `seat` 는 에이전트 사용자의 것이고 무리는 기본 사용자다(setgid). 서버(기본 사용자)가 파일 API 로 작업 폴더를 펼치고 `.git/HEAD` 를 읽을 수 있게 한다.
 * ⚠ 실행기 · SDK · 플러그인 · node 가운데 하나라도 에이전트 사용자의 것이면 켜지 않는다. 이미지가 바뀌어 uid 가 겹치면 에이전트가 그것을 고칠 수 있다.
 */
export const ensureAgent = async (machine: SandboxMachine): Promise<void> =>
{
    const { name, uid } = SANDBOX_AGENT;

    await ensured(machine, "bash", ["-c", [
        "set -e",
        `id -u ${name} >/dev/null 2>&1 || useradd --uid ${uid} --user-group --create-home --shell /bin/bash ${name}`,
        `chmod 700 ${SANDBOX_PATHS.home}`,
        `install -d -o ${name} -g "$(id -gn vercel-sandbox)" -m 2770 ${SANDBOX_PATHS.seat}`,
        `owned="$(find ${SANDBOX_PATHS.runner} ${SANDBOX_PATHS.plugins} "$(dirname "$(dirname "$(readlink -f "$(command -v node)")")")" -uid ${uid} -print -quit 2>/dev/null || true)"`,
        `if [ -n "$owned" ]; then echo "에이전트 사용자의 것이라 믿을 수 없어요: $owned" >&2; exit 1; fi`,
    ].join("\n")], { sudo: true });
};

/**
 * 실행기 묶음과 SDK 를 기본 사용자로 깐다. 에이전트 사용자는 이 자리를 고치지 못하므로 표시(`version`)가 맞으면 SDK 를 다시 깔지 않는다.
 * 묶음은 차례마다 다시 쓴다. 깔려고 정책을 넓혔으면 `true` 이고, 되돌리는 것은 부른 쪽이다.
 */
export const ensureRunner = async (machine: SandboxMachine, bundle: RunnerBundle, policy: SandboxNetworkPolicy): Promise<boolean> =>
{
    const marker = `${SANDBOX_PATHS.runner}/version`;

    await machine.writeFiles([{ path: `${SANDBOX_PATHS.runner}/runner.mjs`, content: bundle.code }]);

    if ((await machine.readFile(marker))?.trim() === bundle.hash)
    {
        return false;
    }

    await machine.writeFiles([
        { path: `${SANDBOX_PATHS.runner}/package.json`, content: utf8(`${JSON.stringify({ private: true, type: "module", dependencies: { "@anthropic-ai/claude-agent-sdk": bundle.sdk } }, null, 4)}\n`) },
    ]);
    await machine.setNetwork(withRegistry(policy));
    await ensured(machine, "npm", ["install", "--omit=dev", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: SANDBOX_PATHS.runner });
    await machine.writeFiles([{ path: marker, content: utf8(bundle.hash) }]);

    return true;
};

/**
 * 작업 폴더를 펼친다. 이미 git 저장소면 그대로 둔다.
 *
 * ⚠ 본보기는 기본 사용자가 에이전트의 자리 밖(`sample`)에 쓰고, 에이전트 사용자가 그것을 작업 폴더로 옮겨 git 을 연다. 기본 사용자나 root 는 `seat` 밑에
 *    쓰지 않는다. 에이전트가 `.git` 을 지우고 작업 폴더에 남의 파일을 가리키는 링크 · 하드 링크를 심어 두면, 그 사용자의 쓰기나 `chown -R` 이 링크 너머를 고친다.
 */
const ensureWork = async (machine: SandboxMachine, sample: () => ReadonlyArray<SandboxFile>): Promise<void> =>
{
    if (await machine.readFile(`${SANDBOX_PATHS.work}/.git/HEAD`) !== undefined)
    {
        return;
    }

    // ⚠ 운영은 본보기 없이 빈 폴더로 시작한다(`seedsSample`). 파일을 하나도 쓰지 않아도 옮길 자리는 있어야 한다
    await ensured(machine, "rm", ["-rf", SANDBOX_PATHS.sample], {});
    await ensured(machine, "mkdir", ["-p", SANDBOX_PATHS.sample], {});
    await machine.writeFiles(sample().map((file) => ({ path: `${SANDBOX_PATHS.sample}/${file.path}`, content: file.content })));
    await ensured(machine, "bash", ["-c", [
        "set -e",
        `mkdir -p ${SANDBOX_PATHS.work}`,
        `cp -R ${SANDBOX_PATHS.sample}/. ${SANDBOX_PATHS.work}/`,
        `cd ${SANDBOX_PATHS.work}`,
        "git init -q -b main",
        "printf '\\n.attachments/\\n' >> .git/info/exclude",
        "git add -A",
        "git -c user.name=os-playground -c user.email=os-playground@localhost commit -q -m '본보기 저장소' --allow-empty",
    ].join(" && ")], { cwd: SANDBOX_PATHS.seat, user: SANDBOX_AGENT.name });
    await ensured(machine, "rm", ["-rf", SANDBOX_PATHS.sample], {});
};

/** 플러그인 폴더를 읽어 올릴 것으로. 읽지 못했거나 너무 크면 까닭을 돌려준다 */
const pluginUploadOf = (path: string): { readonly kind: "ok"; readonly target: string; readonly files: ReadonlyArray<SandboxFile> } | { readonly kind: "skipped"; readonly reason: string } =>
{
    try
    {
        const upload = pluginUpload(path);

        return upload === undefined ? { kind: "skipped", reason: `${PLUGIN_BYTES_LIMIT} 바이트를 넘어요` } : { kind: "ok", ...upload };
    }
    catch (error)
    {
        return { kind: "skipped", reason: error instanceof Error ? error.message : String(error) };
    }
};

/** 명세의 플러그인을 샌드박스에 올린다. 서버 경로 → 샌드박스 경로 */
const ensurePlugins = async (machine: SandboxMachine, spec: TurnSpec): Promise<ReadonlyMap<string, string>> =>
{
    const placed = new Map<string, string>();

    for (const plugin of spec.plugins)
    {
        const upload = pluginUploadOf(plugin.path);

        if (upload.kind !== "ok")
        {
            console.warn(`[kernel] 플러그인을 샌드박스에 싣지 못했어요(${plugin.path}): ${upload.reason}`);
            continue;
        }

        // ⚠ 차례마다 지우고 다시 쓴다. 샌드박스의 셸이 지난 차례에 플러그인의 지시문을 바꿔 두었어도 이 차례에는 승인한 글이 실린다(Vercel 보안 리뷰 #29)
        await ensured(machine, "rm", ["-rf", upload.target], {});
        await machine.writeFiles(upload.files);

        placed.set(plugin.path, upload.target);
    }

    return placed;
};

/** 자리의 샌드박스를 켜는 요청. 실행기와 브라우저(13b)가 같은 요청으로 켜야 같은 샌드박스를 다시 쓴다. 포트는 브라우저 문지기 하나다 */
export const openRequest = (name: string, seat: RunnerSeat): SandboxOpenRequest =>
    ({ name, vcpus: seat.computer?.vcpus ?? 2, tags: { app: "os-playground", seat: seat.key.slice(0, 200) }, ports: [GATE_PORT] });

/**
 * 자리마다의 지속 샌드박스에서 도는 실행기. 연결은 곧바로 돌려주고, 샌드박스를 켜는 동안 보낸 말은 켠 뒤에 보낸 차례대로 보낸다.
 *
 * ⚠ 샌드박스를 켜지 못하면 끝(`end`)에 까닭을 실어 서버가 실패를 알리게 한다.
 * ⚠ 자리의 규격(`seat.computer`)이 없으면 vCPU 둘 · 꼭 닿을 호스트만 연 Limited 로 켠다. 규격을 읽지 못한 차례가 모든 호스트로 열리지 않게 한다.
 * ⚠ 진짜 모델 열쇠(`ANTHROPIC_API_KEY`, `KERNEL_TURN_PROXY=off` 의 옛 길)가 실려 오면 켜지 않는다. 지속 디스크에 열쇠가 남을 수 있다.
 */
export const sandboxHost = (options: SandboxHostOptions): RunnerHost => ({
    isolatesSeats: true,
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

        /** 첫 말(`start`)을 받으면 샌드박스를 켜고 실행기를 띄운다 */
        const boot = async (spec: TurnSpec): Promise<SandboxProcess> =>
        {
            if ((env.ANTHROPIC_API_KEY ?? "") !== "")
            {
                throw new Error("샌드박스에는 진짜 모델 열쇠를 싣지 않아요. KERNEL_TURN_PROXY=off 를 걷어 주세요.");
            }

            const machine = await options.api.open(openRequest(name, seat));
            // ⚠ 네트워크 시크릿은 정책의 헤더 주입으로만 간다(바깥 프록시가 붙인다). 실행기의 환경 · 명세에는 싣지 않는다
            const policy = sandboxNetworkPolicy({ networking, required: options.required, mcpHosts: mcpHostsOf(spec), secrets: seat.secrets?.headers ?? [] });

            await ensureAgent(machine);
            await ensureRunner(machine, options.bundle(), policy);
            await ensureWork(machine, options.sample);
            await machine.setNetwork(policy);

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
            // ⚠ 입력을 닫으면 실행기는 차례를 마치고 나간다. 멈춰 서서 나가지 않으면 잠시 뒤에 끝낸다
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
