import { computerDrift, driftedParts, ownsEnvironment, specOf, type Computer, type ComputerDrift, type ComputerHostKind, type Environment, type EnvironmentSpec, type AgentInstance, type SpecPart } from "@os-playground/agents";

import { personOf, type KernelConfig } from "./config";
import { environmentOfDeployment, NO_ENVIRONMENT } from "./environments";
import { ownsDeployment } from "./project-control";

/**
 * 고용한 에이전트의 컴퓨터. 고용한 에이전트 하나에 컴퓨터 하나가 오래 서 있고(사람의 결정), 그 규격이 고용한 에이전트가 가리키는 환경이다. 컴퓨터를 세우는 일은 어댑터
 * (`ComputerHost`)가 하고, 이 파일은 세우기 · 이어 쓰기 · 멈추기와 어느 설정으로 떴는지를 DB 에 적는다.
 *
 * ⚠ **지금 어댑터는 로컬 하나다**(`localComputers`). 고용할 때 펼친 홈 폴더를 그대로 컴퓨터의 자리로 쓴다. 네트워크 · 패키지 · 자원 ·
 *    금고 줄은 **기록만 하고 지키지 않는다.** 에이전트는 이 서버의 프로세스로 실행되고 이 컴퓨터의 네트워크를 그대로 쓴다. 화면도
 *    같은 말을 적는다. 지키는 일은 13단계의 Vercel Sandbox 어댑터가 맡는다(`docs/findings.md` 의 「Vercel Sandbox 로 옮길 수 있는지」).
 * ⚠ **환경에는 버전이 없어서 컴퓨터가 뜬 설정을 사본으로 남긴다**(`Computer.spec`). 처음 세울 때와 「새 설정으로 다시 띄우기」(`fresh`)에서만
 *    지금 환경의 설정을 담는다. 멈췄다 이어 쓰면 뜬 설정 그대로다. Vercel 의 지속 샌드박스가 스냅숏에서 이어 뜨는 것과 같다.
 * ⚠ 고용한 에이전트 없는 세션은 컴퓨터를 세우지 않는다. 세션마다 쓰고 버리는 작업 폴더(`workspace.ts`)가 그 몫이고, 세션에는 기본 환경만 적는다.
 */
export interface ComputerRequest
{
    readonly deployment: AgentInstance;
    /** 이 컴퓨터가 따를 설정. 처음 세우거나 다시 띄우면 지금 환경의 설정이고, 이어 쓰면 뜬 설정 그대로다 */
    readonly spec: EnvironmentSpec;
    /** 이미 있는 컴퓨터. 없으면 새로 세운다 */
    readonly existing?: Computer;
    readonly root: string;
}

/**
 * 컴퓨터를 세우는 어댑터의 포트. 13단계의 Vercel Sandbox 어댑터는 `start` 에서 `Sandbox.create({ name: 고용한 에이전트 번호, networkPolicy, resources, mounts })`
 * 나 `Sandbox.get({ name, resume: true })` 를, `stop` 에서 `sandbox.stop()`(지속 샌드박스라 스냅숏이 남는다)을 호출한다.
 */
export interface ComputerHost
{
    readonly kind: ComputerHostKind;
    /** 고용한 에이전트의 컴퓨터를 세우거나 이어 쓴다. 일할 자리(로컬은 폴더, 샌드박스는 이름)를 돌려준다 */
    readonly start: (request: ComputerRequest) => Promise<{ readonly location: string }>;
    /** 멈춘다. 파일은 남는다 */
    readonly stop: (computer: Computer) => Promise<void>;
}

/**
 * 로컬 어댑터. 고용할 때 본보기 저장소를 펼친 홈 폴더(`instances.ts` 의 `hire`)를 그대로 쓴다. 세우기도 멈추기도 폴더를 건드리지 않는다.
 *
 * ⚠ 설정의 네트워크 · 패키지 · 자원 · 금고 줄은 지키지 않는다. 받은 설정은 DB 에 적힐 뿐이다.
 */
export const localComputers: ComputerHost = {
    kind: "local",
    start: async ({ deployment }) => ({ location: deployment.home }),
    stop: async () => undefined,
};

// ⚠ `globalThis` 에 둔다. `next dev` 가 모듈을 다시 읽어도 같은 어댑터를 쓴다
const holder = globalThis as typeof globalThis & { osPlaygroundComputerHost?: ComputerHost };

/** 컴퓨터의 어댑터를 넣는다. 넣지 않으면 로컬이다. 테스트와 13단계의 샌드박스 어댑터가 쓴다 */
export const installComputerHost = (host: ComputerHost): void =>
{
    holder.osPlaygroundComputerHost = host;
};

const computerHost = (): ComputerHost => holder.osPlaygroundComputerHost ?? localComputers;

export interface ComputerStartOptions
{
    /** 지금 환경의 설정으로 다시 띄운다. 떠 있어도 다시 세운다 */
    readonly fresh?: boolean;
    readonly now?: Date;
}

/**
 * 고용한 에이전트의 컴퓨터를 세운다. 없으면 지금 환경의 설정으로 새로 세우고, 멈춰 있으면 뜬 설정 그대로 이어 쓰며, 떠 있으면 그대로 돌려준다.
 * `fresh` 면 떠 있어도 지금 환경의 설정으로 다시 띄운다. 없는 고용한 에이전트면 `undefined` 다.
 */
export const startComputer = async (deploymentId: string, config: KernelConfig, options: ComputerStartOptions = {}): Promise<Computer | undefined> =>
{
    const deployment = await config.store.getAgentInstance(config.tenantId, deploymentId);

    if (deployment === undefined)
    {
        return undefined;
    }

    const existing = await config.store.getComputer(config.tenantId, deploymentId);

    if (existing?.status === "running" && options.fresh !== true)
    {
        return existing;
    }

    const host = computerHost();
    const now = (options.now ?? new Date()).toISOString();
    const environment = existing === undefined || options.fresh === true ? await environmentOfDeployment(deployment, config) : undefined;
    const spec = environment === undefined ? existing?.spec : specOf(environment);

    if (spec === undefined)
    {
        return undefined;
    }

    const { location } = await host.start({ deployment, spec, root: config.root, ...(existing === undefined ? {} : { existing }) });

    return config.store.saveComputer(config.tenantId, {
        deploymentId,
        environmentId: environment?.id ?? existing?.environmentId ?? "",
        host: host.kind,
        location,
        status: "running",
        spec,
        bootedAt: environment === undefined ? (existing?.bootedAt ?? now) : now,
        updatedAt: now,
    });
};

/**
 * 「새 설정으로 재시작」(`POST /api/deployments/[id]/computer`). 지금 환경의 설정으로 다시 띄운다. 없는 고용한 에이전트면 `missing`, 보관한 고용한 에이전트면 `archived` 다.
 *
 * ⚠ **그 고용한 에이전트에 적힌 환경의 주인만 다시 띄운다**(보안 리뷰 2026-11-19). 다시 띄우면 그 환경의 지금 설정이 컴퓨터에 실리므로 주인이 정할 일이다. 다른 사람이면
 *    `view-only` 다. 환경이 적히지 않은 고용한 에이전트는 기본 설정이라 막지 않는다. 남이 고용한 에이전트는 없는 것이라 `missing` 이다(`ownsDeployment`, 2026-11-20).
 */
export const restartComputer = async (deploymentId: string, config: KernelConfig, now: Date = new Date()): Promise<Computer | "missing" | "archived" | "view-only"> =>
{
    const deployment = await config.store.getAgentInstance(config.tenantId, deploymentId);

    // ⚠ 남이 고용한 에이전트는 없는 것이다(`ownsDeployment`, 2026-11-20)
    if (deployment === undefined || !await ownsDeployment(deploymentId, config))
    {
        return "missing";
    }

    if (deployment.status === "archived")
    {
        return "archived";
    }

    const environment = await environmentOfDeployment(deployment, config);

    if (environment.id !== NO_ENVIRONMENT && !ownsEnvironment(personOf(config), environment))
    {
        return "view-only";
    }

    return (await startComputer(deploymentId, config, { fresh: true, now })) ?? "missing";
};

/** 고용한 에이전트의 컴퓨터를 멈춘다. 파일과 뜬 설정은 남는다. 컴퓨터가 없으면 `undefined` 다 */
export const stopComputer = async (deploymentId: string, config: KernelConfig, now: Date = new Date()): Promise<Computer | undefined> =>
{
    const existing = await config.store.getComputer(config.tenantId, deploymentId);

    if (existing === undefined || existing.status === "stopped")
    {
        return existing;
    }

    await computerHost().stop(existing);

    return config.store.saveComputer(config.tenantId, { ...existing, status: "stopped", updatedAt: now.toISOString() });
};

/** 화면에 싣는 컴퓨터. 뜬 설정(`spec`)은 그 설정을 띄운 환경이 보는 사람의 것일 때만 싣는다 */
export type ComputerSeen = Omit<Computer, "spec"> & { readonly spec?: EnvironmentSpec };

/**
 * 고용한 에이전트 화면이 보이는 컴퓨터(`full`): 고용한 에이전트가 지금 가리키는 환경, 컴퓨터가 뜬 설정, 그 둘이 맞는지와 바뀐 자리. 환경의 주인에게만 준다.
 * 다른 사람의 환경이면(`others`) 환경의 이름과 옛 설정인지만 준다(보안 리뷰 2026-11-19).
 */
export type ComputerView =
    | {
        readonly kind: "full";
        readonly environment: Environment;
        readonly computer?: ComputerSeen;
        /** 컴퓨터가 없으면 `none` 이다 */
        readonly drift: ComputerDrift | "none";
        readonly changed: ReadonlyArray<SpecPart>;
    }
    | { readonly kind: "others"; readonly environment: { readonly name: string }; readonly drift: ComputerDrift | "none" };

/**
 * 고용한 에이전트의 컴퓨터를 화면에 보인다. 없거나 남이 고용한 에이전트면 `undefined` 다(2026-11-20).
 *
 * ⚠ **환경은 사람의 것이라 설정 · 컴퓨터 · 메타데이터 · 비밀의 이름은 주인에게만 싣는다.**
 *    고용한 사람과 적힌 환경의 주인이 다르면(내 환경만 고르기 전의 옛 줄) 고용한 사람은 이름과 옛 설정인지만 받는다.
 *    환경이 적히지 않은 고용한 에이전트의 기본 설정(`NO_ENVIRONMENT`)은 주인도 비밀도 없어 그대로 보인다.
 * ⚠ **컴퓨터가 뜬 설정은 그 설정을 띄운 환경의 사본이다.** 남의 환경으로 뜬 컴퓨터를 내 환경으로 옮겨도 뜬 설정과 바뀐 자리는 싣지 않는다(보안 리뷰 2026-11-19).
 *    옮겨 갔다는 것(`moved`)과 뜬 때 · 상태만 준다.
 */
export const computerView = async (deploymentId: string, config: KernelConfig): Promise<ComputerView | undefined> =>
{
    const deployment = await config.store.getAgentInstance(config.tenantId, deploymentId);

    // ⚠ 남이 고용한 에이전트는 없는 것이다(`ownsDeployment`, 2026-11-20)
    if (deployment === undefined || !await ownsDeployment(deploymentId, config))
    {
        return undefined;
    }

    const [environment, computer] = await Promise.all([environmentOfDeployment(deployment, config), config.store.getComputer(config.tenantId, deploymentId)]);
    const drift = computer === undefined ? "none" : computerDrift(computer, environment);

    if (environment.id !== NO_ENVIRONMENT && !ownsEnvironment(personOf(config), environment))
    {
        return { kind: "others", environment: { name: environment.name }, drift };
    }

    if (computer === undefined)
    {
        return { kind: "full", environment, drift, changed: [] };
    }

    if (!await bootedFromMine(computer, environment, config))
    {
        const { spec: _hidden, ...rest } = computer;

        return { kind: "full", environment, computer: rest, drift, changed: [] };
    }

    return { kind: "full", environment, computer, drift, changed: driftedParts(computer.spec, specOf(environment)) };
};

/** 컴퓨터가 뜬 설정을 보는 사람에게 보여도 되는가. 기본 설정 · 지금 환경(주인을 이미 쟀다) · 보는 사람의 환경으로 뜬 것만이다. 지운 환경은 주인을 몰라 감춘다 */
const bootedFromMine = async (computer: Computer, environment: Environment, config: KernelConfig): Promise<boolean> =>
{
    if (computer.environmentId === "" || computer.environmentId === NO_ENVIRONMENT || computer.environmentId === environment.id)
    {
        return true;
    }

    const booted = await config.store.getEnvironment(config.tenantId, computer.environmentId);

    return booted !== undefined && ownsEnvironment(personOf(config), booted);
};
