import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import { memoryStore, type Member, type Store, type Tenant } from "@os-playground/agents";

/**
 * 커널이 환경 변수에서 읽는 설정.
 *
 * | 변수 | 뜻 |
 * |---|---|
 * | `KERNEL_MODE` | `real` 이면 Agent SDK 를 실물로 돌리고 녹취를 남긴다. 그 밖에는 녹취를 재생한다 |
 * | `KERNEL_MODEL` | 실물 세션의 모델. 비우면 열쇠의 길에 맞춰 Claude Opus 5.5 를 쓴다 |
 * | `KERNEL_REPLAY_SPEED` | 재생 속도. 녹취의 사건 사이 간격을 이 값으로 나눈다. `0` 이면 기다리지 않는다 |
 * | `CLAUDE_API_KEY` | Console 에서 발급한 열쇠. 있으면 Anthropic 에 바로 간다. 사람이 이 이름으로 환경에 넣었다 |
 * | `ANTHROPIC_API_KEY` | 위 열쇠가 없을 때 쓰는 Console 열쇠. SDK 가 원래 읽는 이름이다 |
 * | `AI_GATEWAY_API_KEY` | Console 열쇠가 하나도 없을 때만 Vercel AI Gateway 를 지난다 |
 *
 * ⚠ **SDK 에 넘기는 환경 변수를 새로 짠다.** 이 서버를 클로드 코드 안에서 띄우면 바깥 세션의 `CLAUDE*` · `ANTHROPIC_*`
 *    변수가 그대로 따라와 SDK 가 띄우는 클로드 코드가 바깥 세션의 설정과 열쇠를 집는다. 그 변수들을 걷고 우리 것만 싣는다.
 * ⚠ **Console 열쇠를 게이트웨이보다 먼저 쓴다**(2026-11-04 사람의 요청). 어느 이름으로 넣었든 SDK 에는 `ANTHROPIC_API_KEY`
 *    로 넘긴다. 클라우드 환경에 넣은 변수는 새 세션부터 보이므로, 이미 떠 있는 컨테이너에서는 게이트웨이로 떨어질 수 있다.
 * ⚠ **`CLAUDE_CONFIG_DIR` 을 저장소 안으로 돌린다.** 세션의 기록(JSONL)이 사람의 `~/.claude` 에 섞이지 않고
 *    `.sessions/.claude` 에 쌓인다. 2단계의 세션 목록이 이 자리를 읽는다.
 */
export type KernelMode = "real" | "replay";

export type KeyRoute = "anthropic" | "gateway" | "none";

export interface KernelConfig
{
    /** 세션 · 사건 · 프로젝트 · 정의 · 인스턴스 · 메모리를 두는 장부. 창이 띄울 때 `installStore` 로 넣는다 */
    readonly store: Store;
    /** 이 창이 일하는 테넌트. 로그인이 들어오기 전에는 로컬 테넌트 하나다 */
    readonly tenantId: string;
    readonly mode: KernelMode;
    readonly root: string;
    readonly model: string;
    readonly route: KeyRoute;
    readonly replaySpeed: number;
    readonly sdkEnv: Readonly<Record<string, string | undefined>>;
}

const GATEWAY_URL = "https://ai-gateway.vercel.sh/claude-code";

const DEFAULT_MODEL: Readonly<Record<KeyRoute, string>> = {
    anthropic: "claude-opus-5-5",
    gateway: "anthropic/claude-opus-5.5",
    none: "claude-opus-5-5",
};

// ⚠ `CLAUDE_API_KEY` 도 이 무늬에 걸려 걷힌다. 열쇠는 `keyEnv` 가 `ANTHROPIC_API_KEY` 로 다시 싣는다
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

/** Console 열쇠. `CLAUDE_API_KEY` 를 먼저 보고 없으면 `ANTHROPIC_API_KEY` 를 본다 */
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

/** 로그인이 들어오기 전(5단계)의 테넌트 하나 */
export const LOCAL_TENANT: Tenant = { id: "00000000-0000-4000-8000-000000000001", name: "로컬" };

/**
 * 로그인이 들어오기 전의 사람 하나. 창을 쓰는 사람이고 로컬 테넌트의 소유자다(10단계).
 *
 * ⚠ 소유자는 조직 드라이브의 모든 공간을 읽고 쓴다(`canRead` · `canWrite`). 팀에 들지 않아도 창에서 모든 팀과 프로젝트의 공간을 본다.
 */
export const LOCAL_USER: { readonly id: string; readonly name: string } = { id: "00000000-0000-4000-8000-000000000101", name: "나" };

const LOCAL_MEMBER: Omit<Member, "tenantId"> = { userId: LOCAL_USER.id, role: "owner", name: LOCAL_USER.name };

interface Ledger
{
    readonly store: Store;
    readonly tenant: Tenant;
}

// ⚠ `globalThis` 에 둔다. `next dev` 가 모듈을 다시 읽어도 같은 장부를 쓴다
const holder = globalThis as typeof globalThis & { osPlaygroundLedger?: Ledger };

/**
 * 커널이 쓸 장부를 넣는다. 창은 서버가 뜰 때 한 번 부른다(`apps/shell/src/instrumentation.ts`). 테넌트의 행을 먼저 세운다.
 *
 * ⚠ 넣지 않으면 메모리 장부로 돈다. 테스트는 그대로 쓰고, 서버가 다시 뜨면 비는 것을 받아들인다.
 */
export const installStore = async (store: Store, tenant: Tenant = LOCAL_TENANT): Promise<void> =>
{
    await store.ensureTenant(tenant);

    if (tenant.id === LOCAL_TENANT.id)
    {
        await store.ensureMember(tenant.id, LOCAL_MEMBER);
    }

    holder.osPlaygroundLedger = { store, tenant };
};

const ledger = (): Ledger =>
{
    holder.osPlaygroundLedger ??= { store: memoryStore(), tenant: LOCAL_TENANT };

    return holder.osPlaygroundLedger;
};

/**
 * 장부에 로컬 테넌트와 창의 사람이 서 있게 한다. 메모리 장부를 쓰다가 다른 장부로 바꾼 뒤에도 안전하게 부른다.
 *
 * ⚠ 로컬이 아닌 조직은 세운 쪽(`installStore` · 조직 만들기)이 이름과 함께 이미 세웠다. 여기서 다시 세우면 그 이름이 번호로 덮이므로
 *    건드리지 않는다. 템플릿을 다른 조직에 넣을 때 그 조직의 설정으로 커널을 부르는 것이 그 자리다.
 */
export const ensureTenant = async (config: KernelConfig): Promise<void> =>
{
    if (config.tenantId !== LOCAL_TENANT.id)
    {
        return;
    }

    await config.store.ensureTenant(LOCAL_TENANT);
    await config.store.ensureMember(config.tenantId, LOCAL_MEMBER);
};

export const readConfig = (env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): KernelConfig =>
{
    const root = findRoot(cwd);
    const route = routeOf(env);
    const inherited = Object.fromEntries(Object.entries(env).filter(([name]) => !INHERITED.test(name)));
    const speed = Number(env.KERNEL_REPLAY_SPEED ?? "4");

    const { store, tenant } = ledger();

    return {
        store,
        tenantId: tenant.id,
        mode: env.KERNEL_MODE === "real" ? "real" : "replay",
        root,
        model: (env.KERNEL_MODEL ?? "") === "" ? DEFAULT_MODEL[route] : (env.KERNEL_MODEL ?? ""),
        route,
        replaySpeed: Number.isFinite(speed) && speed >= 0 ? speed : 4,
        sdkEnv: { ...inherited, ...keyEnv(route, env), CLAUDE_CONFIG_DIR: join(root, ".sessions", ".claude") },
    };
};
