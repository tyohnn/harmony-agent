import type { SandboxNetworkPolicy } from "@os-playground/agents";

/**
 * 샌드박스 어댑터(`sandbox.ts`)의 자리와 포트. 샌드박스 디스크의 배치, 테스트가 가짜를 넣는 포트(`SandboxApi` · `SandboxMachine`),
 * 명령 하나를 돌려 실패를 오류로 바꾸는 `ensured` 를 둔다. 실행기(`sandbox.ts`) · 플러그인(`sandbox-plugins.ts`) · 브라우저(`sandbox-browser.ts`)가 함께 쓴다.
 */
export const SANDBOX_ROOT = "/vercel/sandbox";

/**
 * 샌드박스의 기본 사용자. 서버가 사용자를 정하지 않고 실행하는 명령(설치 · 문지기)이 이 사용자로 실행되고, 암호 없이 sudo 를 쓴다.
 * ⚠ 이미지(`vercel-sandbox.ts` 의 `SANDBOX_IMAGE`, Ubuntu)가 정한다. 옛 런타임(Amazon Linux)은 `vercel-sandbox` 였다.
 */
export const SANDBOX_DEFAULT_USER = "ubuntu";

/** 기본 사용자의 HOME. 서버가 기본 사용자로 실행하는 명령(설치 · 문지기)에 쓴다. 실물에서 잰 값이다(`docs/findings.md` 「자리의 샌드박스를 Ubuntu 이미지로」) */
export const SANDBOX_DEFAULT_HOME = "/vercel";

/** 실행기 · SDK · 도구가 실행되는 OS 사용자. sudo 가 없고, 이미지의 어느 파일도 이 uid 의 것이 아니다 */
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
    /** 데스크톱(2026-11-20)을 깐 표지. 기본 사용자의 것이다 */
    desktop: `${SANDBOX_ROOT}/.desktop`,
    /** 브라우저(13b)의 프로필. 데몬이 에이전트 사용자로 실행되어 그 사용자의 자리에 둔다 */
    browserProfile: `${SANDBOX_ROOT}/seat/.browser-profile`,
    home: `/home/${SANDBOX_AGENT.name}`,
} as const;

/** 실행기 묶음(`scripts/build-runner.mjs`). `hash` 가 바뀌면 다시 싣는다 */
export interface RunnerBundle
{
    readonly code: Uint8Array;
    readonly hash: string;
    /** 샌드박스에 깔 Agent SDK 의 버전 */
    readonly sdk: string;
}

export interface SandboxFile
{
    readonly path: string;
    readonly content: Uint8Array;
}

/** 샌드박스의 명령을 누구로 실행하는지. root(`sudo`)와 다른 사용자(`user`)는 함께 줄 수 없고, 둘 다 없으면 기본 사용자(`SANDBOX_DEFAULT_USER`)다 */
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

/** 샌드박스에서 오래 실행되는 명령 하나. stdin 을 열어 둔다 */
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

export const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

export const ensured = async (machine: SandboxMachine, cmd: string, args: ReadonlyArray<string>, options: SandboxRunOptions): Promise<void> =>
{
    const result = await machine.run(cmd, args, options);

    if (result.exitCode !== 0)
    {
        throw new Error(`${cmd} ${args.join(" ")} 가 ${result.exitCode} 로 끝났어요: ${result.stderr.slice(-500)}`);
    }
};
