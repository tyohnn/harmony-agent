import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import { memoryBytes, memoryStore, NOBODY, systemPrincipal, type AppCredentialAccess, type ByteStore, type Member, type Principal, type Runner, type Store, type SystemPath, type Tenant, type TenantRow } from "@os-playground/agents";

import { changeBus, loggingStore } from "./changes";
import type { HiggsInstall } from "./higgs";

/**
 * 커널이 환경 변수에서 읽는 설정.
 *
 * | 변수 | 뜻 |
 * |---|---|
 * | `KERNEL_MODE` | `real` 이면 Agent SDK 를 실물로 실행하고 녹화를 남긴다. 그 밖에는 녹화를 재생한다 |
 * | `KERNEL_MODEL` | 실물 세션의 모델. 비우면 키의 길에 맞춰 Claude Opus 5.5 를 쓴다 |
 * | `KERNEL_REPLAY_SPEED` | 재생 속도. 녹화의 이벤트 사이 간격을 이 값으로 나눈다. `0` 이면 기다리지 않는다 |
 * | `CLAUDE_API_KEY` | Console 에서 발급한 키. 있으면 Anthropic 에 바로 간다. 사람이 이 이름으로 환경에 넣었다 |
 * | `ANTHROPIC_API_KEY` | 위 키가 없을 때 쓰는 Console 키. SDK 가 원래 읽는 이름이다 |
 * | `AI_GATEWAY_API_KEY` | Console 키가 하나도 없을 때만 Vercel AI Gateway 를 지난다 |
 *
 * ⚠ **SDK 에 넘기는 환경 변수를 새로 짠다.** 이 서버를 클로드 코드 안에서 띄우면 바깥 세션의 `CLAUDE*` · `ANTHROPIC_*`
 *    변수가 그대로 따라와 SDK 가 띄우는 클로드 코드가 바깥 세션의 설정과 키를 집는다. 그 변수들을 걷고 우리 것만 싣는다.
 * ⚠ **Console 키를 게이트웨이보다 먼저 쓴다**(2026-11-04 사람의 요청). 어느 이름으로 넣었든 SDK 에는 `ANTHROPIC_API_KEY`
 *    로 넘긴다. 클라우드 환경에 넣은 변수는 새 세션부터 보이므로, 이미 떠 있는 컨테이너에서는 게이트웨이로 떨어질 수 있다.
 * ⚠ **`CLAUDE_CONFIG_DIR` 을 저장소 안으로 실행한다.** 세션의 기록(JSONL)이 사람의 `~/.claude` 에 섞이지 않고
 *    `.sessions/.claude` 에 쌓인다. 2단계의 세션 목록이 이 자리를 읽는다.
 */
export type KernelMode = "real" | "replay";

export type KeyRoute = "anthropic" | "gateway" | "none";

export interface KernelEnv
{
    /** 세션 · 이벤트 · 프로젝트 · 에이전트 정의 · 인스턴스 · 메모리를 두는 DB. 창이 띄울 때 `installStore` 로 넣는다 */
    readonly store: Store;
    /** 드라이브 파일의 바이트를 두는 저장소. 창이 띄울 때 `installByteStore` 로 넣고, 안 넣으면 메모리 저장소다 */
    readonly bytes: ByteStore;
    /**
     * 프로젝트 공간을 두는 Higgs(2026-11-25, `docs/decisions/2026-11-25-프로젝트-공간을-Higgs-에-둔다.md`). 창이 띄울 때 `installHiggs` 로 넣고, 안 넣으면 없다.
     * 있으면 새로 만든 프로젝트의 공간이 Higgs 에 선다(`higgs-drive.ts`)
     */
    readonly higgs?: HiggsInstall;
    readonly mode: KernelMode;
    readonly root: string;
    readonly model: string;
    readonly route: KeyRoute;
    readonly replaySpeed: number;
    readonly sdkEnv: Readonly<Record<string, string | undefined>>;
    /** 심사용 메일(`OS_REVIEW_EMAIL`). 메일 방식의 리뷰 계정은 이 메일을 데모 워크스페이스에 초대해 둔다. 없으면 메일 방식을 받지 않는다 */
    readonly reviewEmail?: string;
}

/** 한 번 호출하는 데 쓰는 설정. DB 의 읽기 · 쓰기는 모두 `tenantId` 로 좁히고, 누가 호출했는지는 `principal` 이 말한다 */
export interface KernelConfig extends KernelEnv
{
    /** 호출하는 조직. 관문이나 DB 의 줄이 정해 넘긴다 */
    readonly tenantId: string;
    readonly principal: Principal;
    /**
     * 이 부름이 쓸 수 있는 앱의 자격 증명(13단계 환경의 금고 줄). 세션 · 고용한 에이전트에 묶인 부름만 싣고(`session-spec.ts`), 없으면 조직의 자격 증명을
     * 모두 쓴다(앱 목록의 연결 상태 · 연결하기)
     */
    readonly appCredentials?: AppCredentialAccess;
    /**
     * 이 부름의 실행 주체(2026-11-18, `@os-playground/agents` 의 `runnerOf`). 그 사람이 추가한 앱과 그 사람의 연결만 싣는다. 세션 · 고용한 에이전트에 묶인 부름과
     * 턴은 설정이 싣고(`session-spec.ts` · `runner.ts`), 없으면 호출한 사람이다(사람 없이 실행되는 길은 아무도 아니다)
     */
    readonly runner?: Runner;
}

const GATEWAY_URL = "https://ai-gateway.vercel.sh/claude-code";

const DEFAULT_MODEL: Readonly<Record<KeyRoute, string>> = {
    anthropic: "claude-opus-5-5",
    gateway: "anthropic/claude-opus-5.5",
    none: "claude-opus-5-5",
};

// ⚠ `CLAUDE_API_KEY` 도 이 무늬에 걸려 걷힌다. 키는 `keyEnv` 가 `ANTHROPIC_API_KEY` 로 다시 싣는다
const INHERITED = /^(CLAUDE|ANTHROPIC_|AI_GATEWAY_)/;

/** `turbo.json` 이 있는 첫 조상 폴더. 창은 `apps/shell` 에서 뜨므로 거기서부터 올라간다 */
export const findRoot = (from: string): string =>
{
    let dir = from;

    while (!existsSync(join(dir, "turbo.json")))
    {
        const parent = dirname(dir);

        if (parent === dir)
        {
            return from;
        }

        dir = parent;
    }

    return dir;
};

/** Console 키. `CLAUDE_API_KEY` 를 먼저 보고 없으면 `ANTHROPIC_API_KEY` 를 본다 */
const consoleKey = (env: NodeJS.ProcessEnv): string =>
    (env.CLAUDE_API_KEY ?? "") !== "" ? (env.CLAUDE_API_KEY ?? "") : (env.ANTHROPIC_API_KEY ?? "");

const routeOf = (env: NodeJS.ProcessEnv): KeyRoute =>
{
    if (consoleKey(env) !== "")
    {
        return "anthropic";
    }

    return (env.AI_GATEWAY_API_KEY ?? "") !== "" ? "gateway" : "none";
};

const keyEnv = (route: KeyRoute, env: NodeJS.ProcessEnv): Record<string, string> =>
{
    switch (route)
    {
        case "anthropic":
            return { ANTHROPIC_API_KEY: consoleKey(env) };
        case "gateway":
            // ⚠ 빈 ANTHROPIC_API_KEY 가 있어야 한다. 클로드 코드는 그 값을 먼저 보고, 있으면 AUTH_TOKEN 을 쓰지 않는다
            return { ANTHROPIC_BASE_URL: GATEWAY_URL, ANTHROPIC_AUTH_TOKEN: env.AI_GATEWAY_API_KEY ?? "", ANTHROPIC_API_KEY: "" };
        case "none":
            return {};
    }
};

/** 로컬 조직. 로그인이 들어오기 전(5단계)의 테넌트 하나였고, 12단계부터는 로컬 어댑터의 첫 시드 조직이다 */
export const LOCAL_TENANT: Tenant = { id: "00000000-0000-4000-8000-000000000001", name: "Playground" };

/**
 * 로컬 조직의 소유자. 로그인이 들어오기 전에는 창을 쓰는 사람 하나였고(10단계), 12단계부터는 로컬 어댑터의 첫 시드 계정이다.
 *
 * ⚠ 소유자는 조직 드라이브의 모든 공간을 읽고 쓴다(`canRead` · `canWrite`). 팀에 들지 않아도 창에서 모든 팀과 프로젝트의 공간을 본다.
 */
export const LOCAL_USER: { readonly id: string; readonly name: string } = { id: "00000000-0000-4000-8000-000000000101", name: "김지수" };

const LOCAL_MEMBER: Omit<Member, "tenantId"> = { userId: LOCAL_USER.id, role: "owner", name: LOCAL_USER.name };

/** 로컬 조직의 소유자로 호출하는 사람. 커널 테스트가 쓴다 */
export const LOCAL_OWNER: Principal = { kind: "person", userId: LOCAL_USER.id, role: "owner", name: LOCAL_USER.name };

// ⚠ `globalThis` 에 둔다. `next dev` 가 모듈을 다시 읽어도 같은 DB 를 쓴다. DB 는 프로세스에 하나이고 요청마다 바뀌지 않는다
const holder = globalThis as typeof globalThis & { osPlaygroundLedger?: Store; osPlaygroundBytes?: ByteStore; osPlaygroundHiggs?: HiggsInstall };

/**
 * 커널이 쓸 DB 를 넣는다. 창은 서버가 뜰 때 한 번 호출한다(`apps/shell/src/instrumentation.ts`). 로컬 조직의 행을 먼저 세운다.
 *
 * ⚠ 넣지 않으면 메모리 DB 로 실행된다. 테스트는 그대로 쓰고, 서버가 다시 뜨면 비는 것을 받아들인다.
 */
export const installStore = async (store: Store): Promise<void> =>
{
    const now = new Date().toISOString();

    await store.ensureTenant(LOCAL_TENANT, now);
    await store.ensureMember(LOCAL_TENANT.id, LOCAL_MEMBER, now);

    holder.osPlaygroundLedger = loggingStore(store, notifyChange);
};

// ⚠ 조직의 로그에 덧붙일 때마다 그 번호를 버스에 알린다(`changes.ts`). 버스는 알릴 때 선택하므로 DB 를 넣은 뒤에 버스를 넣어도 된다
const notifyChange = (tenantId: string, seq: number): void => changeBus().publish(tenantId, seq);

const ledger = (): Store =>
{
    holder.osPlaygroundLedger ??= loggingStore(memoryStore(), notifyChange);

    return holder.osPlaygroundLedger;
};

/**
 * 커널이 쓸 바이트 저장소를 넣는다. 창은 서버가 뜰 때 한 번 호출한다(`apps/shell/src/instrumentation.ts`, 선택하기는 `@os-playground/store` 의
 * `chooseByteStore`). 넣지 않으면 메모리 저장소로 실행된다.
 */
export const installByteStore = (bytes: ByteStore): void =>
{
    holder.osPlaygroundBytes = bytes;
};

/**
 * 커널이 쓸 Higgs 를 넣는다. 창은 서버가 뜰 때 한 번 호출한다(`apps/shell/src/instrumentation.ts`, 짓기는 `@os-playground/higgs` 의 `higgsFromEnv`). `undefined` 면 걷는다.
 *
 * ⚠ 걷어도 이미 Higgs 에 선 프로젝트는 native 로 내려가지 않는다(`higgs-drive.ts`). 그 공간의 쓰기는 맞추지 못했다고 알린다.
 */
export const installHiggs = (higgs: HiggsInstall | undefined): void =>
{
    holder.osPlaygroundHiggs = higgs;
};

/**
 * 새 프로젝트의 공간을 어디에 둘지(2026-11-25, `docs/decisions/2026-11-25-프로젝트-공간을-Higgs-에-둔다.md`). Higgs 를 넣은 배포면 `higgs` 이고 아니면 칸을 두지 않는다(native).
 * `openProject` 와 기본 프로젝트가 만들 때 한 번 적고 바꾸지 않는다. 나중에 Higgs 를 켜거나 걷어도 옛 프로젝트는 그대로다
 */
export const driveBackendOf = (config: Pick<KernelEnv, "higgs">): { readonly driveBackend?: "higgs" } =>
    config.higgs === undefined ? {} : { driveBackend: "higgs" };

const byteStore = (): ByteStore =>
{
    holder.osPlaygroundBytes ??= memoryBytes();

    return holder.osPlaygroundBytes;
};

/**
 * DB 에 로컬 조직과 그 소유자가 서 있게 한다. 메모리 DB 를 쓰다가 다른 DB 로 바꾼 뒤에도 안전하게 호출한다.
 *
 * ⚠ 로컬이 아닌 조직은 세운 쪽(시드 · 조직 만들기)이 이름과 함께 이미 세웠다. 여기서 다시 세우면 그 이름이 번호로 덮이므로
 *    건드리지 않는다. 템플릿을 다른 조직에 넣을 때 그 조직의 설정으로 커널을 호출하는 것이 그 자리다.
 */
export const ensureTenant = async (config: KernelConfig): Promise<void> =>
{
    if (config.tenantId !== LOCAL_TENANT.id)
    {
        return;
    }

    const now = new Date().toISOString();

    await config.store.ensureTenant(LOCAL_TENANT, now);
    await config.store.ensureMember(config.tenantId, LOCAL_MEMBER, now);
};

/** 프로세스의 설정. 환경 변수와 DB 만 읽고, 어느 조직 · 누구인지는 담지 않는다 */
export const kernelEnv = (env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): KernelEnv =>
{
    const root = findRoot(cwd);
    const route = routeOf(env);
    const inherited = Object.fromEntries(Object.entries(env).filter(([name]) => !INHERITED.test(name)));
    const speed = Number(env.KERNEL_REPLAY_SPEED ?? "4");

    return {
        store: ledger(),
        bytes: byteStore(),
        ...(holder.osPlaygroundHiggs === undefined ? {} : { higgs: holder.osPlaygroundHiggs }),
        mode: env.KERNEL_MODE === "real" ? "real" : "replay",
        root,
        model: (env.KERNEL_MODEL ?? "") === "" ? DEFAULT_MODEL[route] : (env.KERNEL_MODEL ?? ""),
        route,
        replaySpeed: Number.isFinite(speed) && speed >= 0 ? speed : 4,
        sdkEnv: { ...inherited, ...keyEnv(route, env), CLAUDE_CONFIG_DIR: join(root, ".sessions", ".claude") },
        ...((env.OS_REVIEW_EMAIL ?? "").trim() === "" ? {} : { reviewEmail: (env.OS_REVIEW_EMAIL ?? "").trim() }),
    };
};

/**
 * 한 번 호출하는 데 쓰는 설정. 프로세스의 설정에 호출하는 조직과 호출하는 쪽을 더한다.
 *
 * ⚠ **조직은 요청마다 경계에서 넘긴다.** 창의 창구는 관문이 확정한 사람으로, 사람 없이 실행되는 길은 DB 의 줄이나 서명한 키가 정한
 *    조직의 시스템으로 이 함수를 호출한다. 모듈 스코프에 조직을 두지 않는다(`docs/decisions/2026-11-05-행위자는-요청마다-경계에서-넘기고-조직은-쿠키에-둔다.md`).
 */
export const kernelFor = (tenantId: string, principal: Principal, env: KernelEnv = kernelEnv()): KernelConfig => ({ ...env, tenantId, principal });

/** 사람 없이 실행되는 길의 설정. 조직은 호출하는 쪽이 DB 의 줄이나 서명한 키에서 읽어 넘긴다 */
export const systemKernel = (tenantId: string, via: SystemPath, env: KernelEnv = kernelEnv()): KernelConfig => kernelFor(tenantId, systemPrincipal(via), env);

/**
 * 사람의 쿠키 없이 들어온 길의 설정. DB 의 줄(고용한 에이전트 · 앱 이벤트 구독)이 정한 조직의 시스템으로 호출한다. 없는 줄이면 `undefined` 다.
 *
 * ⚠ 번호가 어느 조직의 줄인지 밝히지 않도록, 호출하는 쪽은 없는 줄을 틀린 서명과 같은 답으로 돌려준다.
 */
export const kernelForRow = async (row: TenantRow, via: SystemPath, env: KernelEnv = kernelEnv()): Promise<KernelConfig | undefined> =>
{
    const tenantId = await env.store.locateTenant(row);

    return tenantId === undefined ? undefined : systemKernel(tenantId, via, env);
};

/** 조직마다 시스템으로 차례로 호출한다. 일정 · 채널의 하루처럼 사람 없이 모든 조직을 실행하는 길이 쓴다 */
export const eachTenant = async <T>(env: KernelEnv, via: SystemPath, work: (config: KernelConfig) => Promise<T>): Promise<ReadonlyArray<T>> =>
{
    const results: Array<T> = [];

    for (const tenant of await env.store.listTenants())
    {
        results.push(await work(systemKernel(tenant.id, via, env)));
    }

    return results;
};

/** 호출한 사람. 시스템이 호출했으면 `undefined` 다 */
export const personOf = (config: Pick<KernelConfig, "principal">): { readonly userId: string; readonly name: string } | undefined =>
    config.principal.kind === "person" ? { userId: config.principal.userId, name: config.principal.name } : undefined;

/**
 * 이 부름의 실행 주체. 설정이 실었으면 그것이고(세션 · 고용한 에이전트 · 턴), 없으면 호출한 사람이다. 사람 없이 실행되는 길은 아무도 아니다(앱을 싣지 않는다).
 */
export const runnerOfCall = (config: Pick<KernelConfig, "principal" | "runner">): Runner =>
    config.runner ?? (config.principal.kind === "person" ? { kind: "person", userId: config.principal.userId } : NOBODY);

/** 이 부름의 앱과 연결의 주인인 사람. 아무도 아니면 `undefined` 다 */
export const appOwnerOf = (config: Pick<KernelConfig, "principal" | "runner">): string | undefined =>
{
    const runner = runnerOfCall(config);

    return runner.kind === "person" ? runner.userId : undefined;
};

/** 로컬 조직의 소유자로 호출하는 설정. 커널 테스트와 로컬 개발의 받침이다 */
export const localConfig = (env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): KernelConfig => kernelFor(LOCAL_TENANT.id, LOCAL_OWNER, kernelEnv(env, cwd));
