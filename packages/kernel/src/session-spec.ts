import { createHash } from "node:crypto";

import { NOBODY, specOf, specText, type AppCredentialAccess, type EnvironmentSpec, type SessionRecord } from "@os-playground/agents";

import { rosterOf, seatOf, seesSeat } from "./access";
import { deploymentRunner, sessionRunner } from "./runner";

import { type KernelConfig } from "./config";
import { defaultEnvironmentOf, environmentForSession, environmentOfTurn } from "./environments";

/**
 * 세션이 실행되는 설정(13단계). 고용한 에이전트의 세션은 그 고용한 에이전트의 컴퓨터가 뜬 설정을, 고용한 에이전트 없는 세션은 그 세션이 적은 환경
 * (없으면 실행 주체의 기본 환경)의 지금 설정을 따른다. 환경이 적히지 않은 고용한 에이전트(하모니)의 세션은 실행 주체의 기본 환경이다
 * (2026-11-19, `environments.ts` 의 `environmentOfTurn`).
 *
 * ⚠ **환경의 「앱 자격 증명」(`computer.app_credentials`)은 커널이 지킨다.** 세션 · 고용한 에이전트에 묶인 부름은 그 설정의 금고 줄을 설정에 싣고
 *    (`withSessionCredentials` · `withDeploymentCredentials`), 금고의 토큰을 꺼내는 `bearerFor` 가 그 줄에 없는 앱의 토큰을 내주지 않는다. 그 앱은
 *    지켜지는 앱을 연결하지 않았을 때와 같은 길로 간다(모델 길에 넘기지 않고, 화면 길은 연결부터 하라는 답이다).
 * ⚠ 고용한 에이전트의 세션은 고용한 에이전트가 지금 가리키는 환경이 아니라 컴퓨터가 뜬 설정을 따른다. 환경을 고쳐도 다시 띄우기 전까지는 뜬 설정이고, 고용한 에이전트 카드가
 *    옛 설정이라고 알린다. 다른 칸(네트워크 · 패키지 · 자원 · 드라이브)과 같은 규칙이다.
 * ⚠ 세션 · 고용한 에이전트에 묶이지 않은 부름(앱 목록의 연결 상태 · 연결하기 · 세션 없이 호출한 화면의 목록)은 금고 줄을 싣지 않아 조직의 자격 증명을 쓴다.
 * ⚠ **세션에 묶인 부름은 그 세션의 실행 주체의 앱과 줄을 싣는다**(`runner`, 2026-11-18). 프로젝트의 세션은 프로젝트를 만든 사람, DM 은 연 사람(소유자가
 *    남의 DM 을 열어 화면의 도구를 호출해도), 그 밖은 호출한 사람이다(`runner.ts` 의 `sessionRunner`). 고용한 에이전트에 묶인 부름(앱 이벤트 구독)은 그 고용한 에이전트가 맡은
 *    프로젝트를 만든 사람이거나 호출한 사람이다.
 * ⚠ **고용한 에이전트의 세션은 열 때 그 컴퓨터가 뜬 환경 · 설정의 지문 · 뜬 때를 세션의 머리에 남긴다**(`sessionSetting`). 환경에는 버전이 없어서, 컴퓨터를
 *    다시 띄운 뒤에도 지난 세션이 어느 설정으로 실행됐는지 가리려면 연 때 적어야 한다. 사본이 아니라 지문인 이유는 사본이 컴퓨터의 줄에 이미 있어서다.
 *    지금 컴퓨터의 지문과 같으면 지금 설정이고, 다르면 그 세션 뒤에 다시 띄운 것이다(`sessionEnvironment`).
 * ⚠ **세션 기록의 환경(`environmentId`)은 실제로 실행된 환경이다.** 고용한 에이전트에 컴퓨터가 있으면 그 컴퓨터가 뜬 환경이라 머리의 `computer.environmentId` 와
 *    같다. 고용한 에이전트가 다른 환경을 가리키게 되어도 다시 띄우기 전에 연 세션은 옛 환경을 적는다. 기록의 환경은 환경 삭제하기를 막는 참조(외래 키)라서,
 *    뜬 환경이 그사이 삭제됐으면 고용한 에이전트가 가리키는 환경을 적는다. 컴퓨터가 없으면 지금까지처럼 고용한 에이전트의 환경이나 기본 환경이다.
 */
export const NO_CREDENTIALS: AppCredentialAccess = { type: "listed", app_ids: [] };

/** 설정의 지문. 칸의 차례와 상관없는 설정 글(`specText`)의 SHA-256 앞 12자리다 */
export const specHash = (spec: EnvironmentSpec): string => createHash("sha256").update(specText(spec)).digest("hex").slice(0, 12);

/** 세션을 열 때 적을 것: 세션이 실제로 실행된 환경과, 고용한 에이전트의 세션이면 그 컴퓨터가 뜬 설정의 지문과 뜬 때 */
export interface SessionSetting
{
    /** 실행 주체가 없고 환경이 적히지 않은 고용한 에이전트의 세션은 적지 않는다(기본 설정으로 돈다) */
    readonly environmentId?: string;
    readonly computer?: { readonly environmentId: string; readonly spec: string; readonly bootedAt: string };
}

/**
 * 세션을 열 때 적을 설정. 고용한 에이전트의 컴퓨터가 있으면 그 컴퓨터가 뜬 환경을 기록의 환경으로 적고 지문 · 뜬 때를 머리에 더한다. 뜬 환경이 삭제됐거나
 * 컴퓨터가 없으면 기록의 환경은 `environmentForSession` 이다
 */
export const sessionSetting = async (config: KernelConfig, instanceId?: string): Promise<SessionSetting> =>
{
    const computer = instanceId === undefined ? undefined : await config.store.getComputer(config.tenantId, instanceId);
    const booted = computer === undefined ? undefined : await config.store.getEnvironment(config.tenantId, computer.environmentId);
    const environmentId = booted?.id ?? await environmentForSession(config, instanceId);
    const recorded = environmentId === undefined ? {} : { environmentId };

    return computer === undefined ? recorded : { ...recorded, computer: { environmentId: computer.environmentId, spec: specHash(computer.spec), bootedAt: computer.bootedAt } };
};

/**
 * 사이드 패널의 환경 줄: 세션이 실행된 환경의 이름과, 고용한 에이전트의 세션이면 연 때의 지문 · 뜬 때와 그 고용한 에이전트의 컴퓨터가 지금도 그 설정인지. 환경은 머리의 뜬 환경을
 * 먼저 보고, 삭제됐으면 세션 기록의 환경이다
 */
export interface SessionEnvironment
{
    readonly id: string;
    readonly name: string;
    readonly computer?: { readonly spec: string; readonly bootedAt: string; readonly current: boolean };
}

export const sessionEnvironment = async (record: SessionRecord, config: KernelConfig): Promise<SessionEnvironment | undefined> =>
{
    const mark = record.header.computer;
    const booted = mark === undefined || mark.environmentId === "" ? undefined : await config.store.getEnvironment(config.tenantId, mark.environmentId);
    const environment = booted ?? (record.environmentId === undefined ? undefined : await config.store.getEnvironment(config.tenantId, record.environmentId));

    if (environment === undefined)
    {
        return undefined;
    }

    if (mark === undefined || record.instanceId === undefined)
    {
        return { id: environment.id, name: environment.name };
    }

    const computer = await config.store.getComputer(config.tenantId, record.instanceId);

    return { id: environment.id, name: environment.name, computer: { spec: mark.spec, bootedAt: mark.bootedAt, current: computer !== undefined && specHash(computer.spec) === mark.spec } };
};

/** 고용한 에이전트의 컴퓨터가 뜬 설정. 컴퓨터가 아직 없으면 고용한 에이전트가 가리키는 환경의 지금 설정이다. 없는 고용한 에이전트면 `undefined` 다 */
export const deploymentSpec = async (deploymentId: string, config: KernelConfig): Promise<EnvironmentSpec | undefined> =>
{
    const deployment = await config.store.getAgentInstance(config.tenantId, deploymentId);

    if (deployment === undefined)
    {
        return undefined;
    }

    // ⚠ 환경이 적히지 않은 고용한 에이전트의 컴퓨터는 기본 설정으로 떠 있다. 그 세션은 실행 주체의 기본 환경으로 돈다
    const computer = deployment.environmentId === undefined ? undefined : await config.store.getComputer(config.tenantId, deploymentId);

    return computer?.spec ?? specOf(await environmentOfTurn(deployment, config));
};

/** 세션이 지금 실행되는 설정 */
export const sessionSpec = async (record: Pick<SessionRecord, "instanceId" | "environmentId">, config: KernelConfig): Promise<EnvironmentSpec> =>
{
    const deployed = record.instanceId === undefined ? undefined : await deploymentSpec(record.instanceId, config);

    if (deployed !== undefined)
    {
        return deployed;
    }

    const recorded = record.environmentId === undefined ? undefined : await config.store.getEnvironment(config.tenantId, record.environmentId);

    return specOf(recorded ?? (await defaultEnvironmentOf(config)));
};

/**
 * 세션에 묶인 부름의 설정. 그 세션이 실행되는 설정의 금고 줄만 쓴다. 없는 세션이거나 호출하는 쪽이 볼 수 없는 세션이면 어느 토큰도 쓰지 않는다.
 *
 * ⚠ **호출하는 쪽이 그 세션을 보는지 먼저 판정한다**(12b). 세션 번호만 알면 남의 DM · 비공개 채널의 자격 증명(그 사람의 연결)으로 앱을
 *    호출하게 된다. 이 함수도 닫힌 쪽으로 둔다. 사람의 화면 · 목록 · 리소스 창구는 보기에 더해 실행 주체까지 보는 `sessionAppConfig` 를 지난다.
 */
export const withSessionCredentials = async (sessionId: string, config: KernelConfig): Promise<KernelConfig> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);
    const [seat, roster] = record === undefined ? [undefined, undefined] : await Promise.all([seatOf(record, config), rosterOf(config)]);

    if (record === undefined || seat === undefined || roster === undefined || !await seesSeat(seat, config, roster))
    {
        return { ...config, appCredentials: NO_CREDENTIALS, runner: NOBODY };
    }

    const spec = await sessionSpec(record, config);

    return {
        ...config,
        appCredentials: spec.computer.app_credentials,
        runner: await sessionRunner(record, config.principal.kind === "person" ? config.principal.userId : undefined, config),
    };
};

/** 호출하는 쪽이 그 세션을 볼 수 있는가. 없는 세션도 `false` 다 */
export const sessionVisible = async (sessionId: string, config: KernelConfig): Promise<boolean> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);

    return record !== undefined && await seesSeat(await seatOf(record, config), config);
};

export type SessionAppConfig = { readonly ok: true; readonly config: KernelConfig } | { readonly ok: false; readonly reason: "forbidden" | "view-only" };

/**
 * 사람이 세션에 선 앱 화면으로 앱을 부를 때의 설정(화면의 도구 호출 · 목록 · 화면 프레임). 볼 수 없는 세션이면 `forbidden` 이다.
 *
 * ⚠ **그 세션의 실행 주체가 호출한 사람이 아니면 `view-only` 다**(보안 리뷰 2026-11-18). 세션의 앱은 실행 주체의 연결로 불리므로, 프로젝트를 보기만 하는
 *    조직원이나 남의 DM 을 보는 소유자가 부르면 만든 사람 · DM 을 연 사람의 토큰이 실린다. 보는 것과 그 사람의 연결로 부르는 것은 다르다.
 * ⚠ 시스템의 길은 그 세션의 턴 자체라 막지 않는다. 실행 주체가 아무도 아니면 어느 줄도 싣지 않으니 막을 것이 없다.
 */
export const sessionAppConfig = async (sessionId: string, config: KernelConfig): Promise<SessionAppConfig> =>
{
    if (!await sessionVisible(sessionId, config))
    {
        return { ok: false, reason: "forbidden" };
    }

    const scoped = await withSessionCredentials(sessionId, config);
    const runner = scoped.runner;

    if (config.principal.kind === "person" && runner?.kind === "person" && runner.userId !== config.principal.userId)
    {
        return { ok: false, reason: "view-only" };
    }

    return { ok: true, config: scoped };
};

/** 고용한 에이전트에 묶인 부름(앱 이벤트 구독)의 설정. 그 고용한 에이전트의 컴퓨터가 뜬 설정의 금고 줄만 쓴다. 없는 에이전트면 어느 토큰도 쓰지 않는다 */
export const withDeploymentCredentials = async (deploymentId: string, config: KernelConfig): Promise<KernelConfig> =>
    ({ ...config, appCredentials: (await deploymentSpec(deploymentId, config))?.computer.app_credentials ?? NO_CREDENTIALS, runner: await deploymentRunner(deploymentId, config) });
