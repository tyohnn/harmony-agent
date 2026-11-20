import { randomUUID } from "node:crypto";

import {
    carriesEnvironmentSecrets,
    defaultEnvironmentDraft,
    envNameUsable,
    emptySecrets,
    environmentIssues,
    newDefaultEnvironment,
    ownsEnvironment,
    sealSecrets,
    secretHostUsable,
    secretIssues,
    secretsView,
    validHost,
    type Environment,
    type EnvironmentDraft,
    type EnvironmentIssue,
    type AgentInstance,
    type SessionSeat,
    type StoredEnvironmentSecrets,
} from "@os-playground/agents";

import { openVault } from "./app-auth/credentials";
import { appOwnerOf, personOf, runnerOfCall, type KernelConfig } from "./config";
import { isManagedDeployment } from "./managed";
import { ownsDeployment } from "./project-control";
import { projectOfDeployment } from "./runner";
import { seal, unseal } from "./vault";

/**
 * 환경(13단계 가운데 샌드박스 없이 하는 몫). Managed Agents 의 Environment 처럼 따로 있는 객체이고, 고용한 에이전트가 환경을 가리킨다. 세션은 그
 * 세션이 실행된 환경을 적는다: 고용한 에이전트가 연 세션은 그 고용한 에이전트의 컴퓨터가 뜬 환경을(`session-spec.ts`), 고용한 에이전트 없는 세션은
 * 실행 주체의 기본 환경을 적는다.
 *
 * ⚠ **환경은 만든 사람의 것이다**(2026-11-19, 도메인의 `ownsEnvironment`). 주인만 보고(목록 · 상세) 설정 · 컴퓨터 · 비밀 · 이름을 바꾸며 보관하고
 *    삭제한다. 조직 소유자도 남의 환경은 없는 환경으로 답한다(`ownEnvironment`, 창구는 404). 에이전트를 고용하거나 고용한 에이전트의 환경을 바꿀 때도 내 환경만 고른다.
 * ⚠ **기본 환경은 (조직, 사람)마다 하나이고 처음 필요할 때 그 사람의 것으로 선다**(`personalDefaultEnvironment`). 목록 · 환경을 고르지 않은 고용한 에이전트 ·
 *    고용한 에이전트 없는 세션에서 세운다. 환경을 고르지 않은 고용한 에이전트는 만든 사람의 기본 환경을 적는다.
 * ⚠ **고용한 에이전트의 턴은 그 고용한 에이전트에 적힌 환경으로 돈다**(`environmentOfTurn`). 사람이 시작하지 않은 턴(일정 · 웹훅)도 같다. 환경이 적히지 않은 고용한 에이전트(하모니)는
 *    그 턴의 실행 주체의 기본 환경으로, 실행 주체가 없으면 기본 설정(`defaultEnvironmentDraft`)으로 돈다.
 * ⚠ 조직은 호출한 쪽이 경계에서 넘긴 설정(`config.tenantId`)이다(12단계). 사람이면 관문이, 시스템이면 DB 의 줄이 정했다.
 * ⚠ 검사(`environmentIssues`)에 걸리면 만들지도 고치지도 않고 고칠 곳을 돌려준다. Managed Agents 가 400 으로 막는 자리다.
 * ⚠ 환경을 고쳐도 이미 떠 있는 컴퓨터는 그대로다. 옛 설정인지는 `computers.ts` 가 알린다.
 */

/** 실행 주체가 없는 턴이 도는 설정의 번호. DB 의 줄이 아니라 기본 설정이라 비어 있다(nil uuid). 컴퓨터의 줄에는 이 번호를 적는다 */
export const NO_ENVIRONMENT = "00000000-0000-0000-0000-000000000000";

const EPOCH = new Date(0).toISOString();

/** 실행 주체가 없는 턴이 도는 설정. 주인도 비밀도 없다 */
const draftEnvironment = (tenantId: string): Environment => ({
    ...defaultEnvironmentDraft(),
    id: NO_ENVIRONMENT,
    tenantId,
    hosting: "cloud",
    metadata: {},
    secrets: secretsView(undefined),
    createdBy: "",
    isDefault: true,
    createdAt: EPOCH,
    updatedAt: EPOCH,
});

/** 사람의 기본 환경. 없으면 이때 그 사람의 것으로 세운다 */
export const personalDefaultEnvironment = async (userId: string, config: KernelConfig, now: Date = new Date()): Promise<Environment> =>
    (await config.store.defaultEnvironment(config.tenantId, userId))
    ?? config.store.ensureDefaultEnvironment(config.tenantId, newDefaultEnvironment(userId, randomUUID(), now.toISOString()));

/**
 * 이 부름의 실행 주체(설정이 실은 실행 주체, 없으면 호출한 사람)의 기본 환경. 아무도 아니면 기본 설정이고, 그 번호는 `NO_ENVIRONMENT` 다
 */
export const defaultEnvironmentOf = async (config: KernelConfig, now: Date = new Date()): Promise<Environment> =>
{
    const person = appOwnerOf(config);

    return person === undefined ? draftEnvironment(config.tenantId) : personalDefaultEnvironment(person, config, now);
};

/** 호출한 사람의 환경. 남의 환경과 사람 없이 호출한 길은 없는 환경이다 */
export const ownEnvironment = async (id: string, config: KernelConfig): Promise<Environment | undefined> =>
{
    const environment = await config.store.getEnvironment(config.tenantId, id);

    return environment !== undefined && ownsEnvironment(personOf(config), environment) ? environment : undefined;
};

/** 호출한 사람의 환경. 기본 환경을 먼저 세우고, 만든 차례로 준다. 사람 없이 호출하면 비었다 */
export const listEnvironments = async (config: KernelConfig): Promise<ReadonlyArray<Environment>> =>
{
    const person = personOf(config);

    if (person === undefined)
    {
        return [];
    }

    await personalDefaultEnvironment(person.userId, config);

    return config.store.listEnvironments(config.tenantId, person.userId);
};

/**
 * 고용한 에이전트가 가리키는 환경. 주인과 상관없이 그 고용한 에이전트에 적힌 환경이다(컴퓨터를 띄우고 턴의 규격을 읽는다). 적히지 않았으면(하모니) 기본 설정이다.
 * 턴이 도는 환경은 `environmentOfTurn` 이다.
 *
 * ⚠ 주인을 보지 않고 읽으니 창구에 그대로 싣지 않는다. 고용한 에이전트 화면은 `computers.ts` 의 `computerView` 가 주인에게만 전체를, 다른 사람에게는 이름만 준다.
 */
export const environmentOfDeployment = async (deployment: Pick<AgentInstance, "environmentId">, config: KernelConfig): Promise<Environment> =>
    (deployment.environmentId === undefined ? undefined : await config.store.getEnvironment(config.tenantId, deployment.environmentId)) ?? draftEnvironment(config.tenantId);

/**
 * 턴이 도는 환경. 고용한 에이전트에 환경이 적혔으면 실행하는 사람과 상관없이 그 환경이고(일정 · 웹훅도), 적히지 않은 고용한 에이전트와 고용한 에이전트 없는 세션은 실행 주체의
 * 기본 환경, 실행 주체가 없으면 기본 설정이다
 */
export const environmentOfTurn = async (deployment: Pick<AgentInstance, "environmentId"> | undefined, config: KernelConfig): Promise<Environment> =>
    deployment?.environmentId === undefined ? defaultEnvironmentOf(config) : environmentOfDeployment(deployment, config);

/** 컴퓨터가 없을 때 세션이 적을 환경. 고용한 에이전트에 적힌 환경, 아니면 실행 주체의 기본 환경이다. 실행 주체가 없으면 적지 않는다 */
export const environmentForSession = async (config: KernelConfig, instanceId?: string): Promise<string | undefined> =>
{
    const deployment = instanceId === undefined ? undefined : await config.store.getAgentInstance(config.tenantId, instanceId);
    const environment = await environmentOfTurn(deployment, config);

    return environment.id === NO_ENVIRONMENT ? undefined : environment.id;
};

/** 새 고용한 에이전트가 가리킬 수 있는 환경인지. 없거나 보관했으면 그 이유이다 */
export type EnvironmentChoice = { readonly kind: "usable"; readonly environment?: Environment } | { readonly kind: "missing" } | { readonly kind: "archived" };

/**
 * 새 고용한 에이전트가 가리킬 환경. 고르지 않으면 호출한 사람의 기본 환경이고(사람 없이 고용하면 적지 않는다), 고르면 내 환경이어야 한다. 남의 환경은 없는 환경이다
 */
export const chooseEnvironment = async (id: string | undefined, config: KernelConfig): Promise<EnvironmentChoice> =>
{
    const person = personOf(config);

    if (id === undefined)
    {
        return person === undefined ? { kind: "usable" } : { kind: "usable", environment: await personalDefaultEnvironment(person.userId, config) };
    }

    const environment = await ownEnvironment(id, config);

    if (environment === undefined)
    {
        return { kind: "missing" };
    }

    return environment.archivedAt === undefined ? { kind: "usable", environment } : { kind: "archived" };
};

export type EnvironmentWrite =
    | { readonly kind: "saved"; readonly environment: Environment }
    | { readonly kind: "invalid"; readonly issues: ReadonlyArray<EnvironmentIssue> }
    | { readonly kind: "sealed_unavailable" }
    /** 사람 없이 만들려 했다. 환경에는 주인이 꼭 있다 */
    | { readonly kind: "no_owner" };

/**
 * 비밀의 봉인 문맥. 조직 · 환경 · 줄의 자리(`env:<이름>` · `host:<호스트>`)에 묶어, 다른 환경이나 다른 줄로 옮겨 적은 글은 풀리지 않는다.
 */
export const secretContextOf = (tenantId: string, environmentId: string, slot: string): string => `os-playground/environment-secret/${tenantId}/${environmentId}/${slot}`;

type Sealing = { readonly kind: "sealed"; readonly secrets: StoredEnvironmentSecrets | undefined } | { readonly kind: "invalid"; readonly issues: ReadonlyArray<EnvironmentIssue> } | { readonly kind: "sealed_unavailable" };

/**
 * 초안의 비밀을 검사하고 봉인한다(2026-11-08). 초안에 비밀이 없으면 `undefined`(지금 것을 둔다)다. 새 값이 있는데 키(`KERNEL_VAULT_KEY`)가
 * 없으면 봉인하지 못해 `sealed_unavailable` 이다. ⚠ 값은 이 함수 밖으로 나가지 않는다. 로그 · 오류 · 답에 싣지 않는다.
 */
const sealDraft = (draft: EnvironmentDraft, environmentId: string, existing: StoredEnvironmentSecrets, config: KernelConfig): Sealing =>
{
    if (draft.secrets === undefined)
    {
        return { kind: "sealed", secrets: undefined };
    }

    const issues = secretIssues(draft.secrets, validHost, existing);

    if (issues.length > 0)
    {
        return { kind: "invalid", issues };
    }

    const hasNew = [...draft.secrets.env_vars, ...draft.secrets.network].some((row) => (row.value ?? "") !== "");
    const vault = openVault(config);

    if (hasNew && !vault.ok)
    {
        return { kind: "sealed_unavailable" };
    }

    return {
        kind: "sealed",
        secrets: sealSecrets(draft.secrets, existing, (plain, slot) => (vault.ok ? seal(vault.key, plain, secretContextOf(config.tenantId, environmentId, slot)) : "")),
    };
};

/** 이름과 설명의 앞뒤 빈칸을 걷는다. 빈 설명은 없는 설명이다 */
const trimmed = (draft: EnvironmentDraft): EnvironmentDraft =>
{
    const { description, ...rest } = draft;
    const text = description?.trim() ?? "";

    return { ...rest, name: draft.name.trim(), ...(text === "" ? {} : { description: text }) };
};

/** 환경을 만든다. 만든 사람이 주인이다. 검사에 걸리면 만들지 않고 고칠 곳을, 사람 없이 호출하면 `no_owner` 를 돌려준다 */
export const createEnvironment = async (draft: EnvironmentDraft, config: KernelConfig, now: Date = new Date()): Promise<EnvironmentWrite> =>
{
    const person = personOf(config);

    if (person === undefined)
    {
        return { kind: "no_owner" };
    }

    const clean = trimmed(draft);
    const issues = environmentIssues(clean);

    if (issues.length > 0)
    {
        return { kind: "invalid", issues };
    }

    const id = randomUUID();
    const sealed = sealDraft(clean, id, emptySecrets(), config);

    if (sealed.kind !== "sealed")
    {
        return sealed;
    }

    // ⚠ 값이 든 초안의 비밀은 DB 로 넘기지 않는다. 봉인한 모양만 넘긴다
    const { secrets: _plain, ...fields } = clean;

    return {
        kind: "saved",
        environment: await config.store.createEnvironment(config.tenantId, {
            ...fields,
            id,
            now: now.toISOString(),
            ...(sealed.secrets === undefined ? {} : { sealedSecrets: sealed.secrets }),
            createdBy: person.userId,
        }),
    };
};

/**
 * 환경을 고친다. 받은 초안 전체로 바꾸고, 설명을 비우면 삭제한다. 검사에 걸리면 고치지 않고 고칠 곳을, 보관한 환경이면 `archived` 를,
 * 없는 환경이면 `undefined` 를 돌려준다.
 *
 * ⚠ 버전이 없어서 그 자리에서 바뀐다. 이 환경으로 떠 있는 컴퓨터는 옛 설정이 되고 화면이 알린다.
 * ⚠ 호스팅을 다른 값으로 보내면 `hosting_locked` 로 거절한다. 메타데이터는 받은 것으로 통째로 바꾼다(비우면 삭제한다).
 * ⚠ **주인만 고친다**(2026-11-19). 남의 환경은 없는 환경이라 `undefined` 다. 환경을 함께 쓰지 않으니 설정 · 컴퓨터 · 비밀을 따로 막지 않는다.
 */
export const updateEnvironment = async (id: string, draft: EnvironmentDraft, config: KernelConfig, now: Date = new Date()): Promise<EnvironmentWrite | "archived" | undefined> =>
{
    const clean = trimmed(draft);
    const issues = environmentIssues(clean);

    if (issues.length > 0)
    {
        return { kind: "invalid", issues };
    }

    const current = await ownEnvironment(id, config);

    if (current === undefined)
    {
        return undefined;
    }

    // ⚠ 호스팅은 만든 뒤에 바꾸지 못한다. 적지 않은 것(`undefined`)은 지금 것을 그대로 두는 뜻이다
    if (clean.hosting !== undefined && clean.hosting !== current.hosting)
    {
        return { kind: "invalid", issues: [{ kind: "hosting_locked", at: "hosting" }] };
    }

    const existing = (await config.store.environmentSecrets(config.tenantId, id)) ?? emptySecrets();
    const sealed = sealDraft(clean, id, existing, config);

    if (sealed.kind !== "sealed")
    {
        return sealed;
    }

    const updated = await config.store.updateEnvironment(
        config.tenantId,
        id,
        {
            name: clean.name,
            description: clean.description ?? null,
            config: clean.config,
            computer: clean.computer,
            metadata: clean.metadata ?? {},
            ...(sealed.secrets === undefined ? {} : { sealedSecrets: sealed.secrets }),
        },
        now.toISOString(),
    );

    return updated === undefined || updated === "archived" ? updated : { kind: "saved", environment: updated };
};

/** 보관한다. 읽기만 하고 새 고용한 에이전트가 가리키지 못한다. 이미 가리키는 고용한 에이전트와 세션은 그대로 간다. 기본 환경은 `default`, 남의 환경은 `undefined` 다 */
export const archiveEnvironment = async (id: string, config: KernelConfig, now: Date = new Date()): Promise<Environment | "default" | undefined> =>
    (await ownEnvironment(id, config)) === undefined ? undefined : config.store.archiveEnvironment(config.tenantId, id, now.toISOString());

/** 삭제한다. 가리키는 고용한 에이전트나 세션이 있으면 `in_use`, 기본 환경이면 `default`, 남의 환경은 `undefined` 다 */
export const deleteEnvironment = async (id: string, config: KernelConfig): Promise<"deleted" | "in_use" | "default" | undefined> =>
    (await ownEnvironment(id, config)) === undefined ? undefined : config.store.deleteEnvironment(config.tenantId, id);

/** 이 환경을 가리키는 고용한 에이전트. 환경을 적지 않은 고용한 에이전트(하모니)는 어느 환경의 고용한 에이전트도 아니다 */
export const environmentDeployments = async (environment: Pick<Environment, "id">, config: KernelConfig): Promise<ReadonlyArray<AgentInstance>> =>
    (await config.store.listAgentInstances(config.tenantId)).filter((deployment) => deployment.environmentId === environment.id);

/**
 * 고용한 에이전트에 지금 적힌 환경을 호출한 사람이 가졌는가. 적힌 환경이 없는 고용한 에이전트(하모니처럼 DB 에 바로 고용한 에이전트)와 없는 고용한 에이전트는 참이다(없는 고용한 에이전트는 DB 가 답한다).
 * 남이 바꾸면 그 고용한 에이전트로 도는 주인의 턴이 남이 정한 설정(네트워크 · 앱 자격 증명)으로 돈다(보안 리뷰 2026-11-20).
 */
const ownsWrittenEnvironment = async (id: string, config: KernelConfig): Promise<boolean> =>
{
    const written = (await config.store.getAgentInstance(config.tenantId, id))?.environmentId;
    const environment = written === undefined ? undefined : await config.store.getEnvironment(config.tenantId, written);

    return environment === undefined || ownsEnvironment(personOf(config), environment);
};

export type DeploymentEnvironmentResult = AgentInstance | "archived" | "managed" | "view-only" | "environment_missing" | "environment_archived" | undefined;

/**
 * 고용한 에이전트가 가리키는 환경을 바꾼다. 남이 고용한 에이전트는 없는 것(`undefined`), 보관한 고용한 에이전트는 `archived`, 하모니의 내부 줄(agent_instance)은 `managed`, 없거나 보관한 환경은
 * 그 이유이다. 남의 환경은 없는 환경이다. 지금 남의 환경이 적힌 고용한 에이전트는 `view-only` 다(그 환경의 주인만 바꾼다, `ownsWrittenEnvironment`).
 *
 * ⚠ 떠 있는 컴퓨터는 바뀌지 않는다. 다시 띄우기 전까지 옛 환경으로 떠 있고, 화면이 알린다.
 */
export const setDeploymentEnvironment = async (id: string, environmentId: string, config: KernelConfig, now: Date = new Date()): Promise<DeploymentEnvironmentResult> =>
{
    if (await isManagedDeployment(id, config))
    {
        return "managed";
    }

    // ⚠ 남이 고용한 에이전트는 없는 것이다(`ownsDeployment`, 2026-11-20)
    if (!await ownsDeployment(id, config))
    {
        return undefined;
    }

    if (!await ownsWrittenEnvironment(id, config))
    {
        return "view-only";
    }

    const choice = await chooseEnvironment(environmentId, config);

    if (choice.kind !== "usable")
    {
        return choice.kind === "missing" ? "environment_missing" : "environment_archived";
    }

    return config.store.updateAgentInstance(config.tenantId, id, { environmentId }, now.toISOString());
};

/** 세션에 실을 때 푼 비밀. 셸의 환경 변수와, 호스트마다 넣을 헤더 하나다 */
export interface OpenedEnvironmentSecrets
{
    readonly env: Readonly<Record<string, string>>;
    readonly headers: ReadonlyArray<{ readonly host: string; readonly header: string; readonly value: string }>;
}

/**
 * 환경의 비밀을 푼다. ⚠ **창구에 싣지 않는다.** 세션의 셸과 그 호스트로 가는 요청의 헤더에 싣는 실행 쪽만 호출한다. 풀리지 않는 줄
 * (키가 바뀌었거나 다른 줄에서 옮겨 적은 글)은 뺀다. 없는 환경이면 `undefined` 다.
 */
export const openEnvironmentSecrets = async (id: string, config: KernelConfig): Promise<OpenedEnvironmentSecrets | undefined> =>
{
    const stored = await config.store.environmentSecrets(config.tenantId, id);
    const vault = openVault(config);

    if (stored === undefined)
    {
        return undefined;
    }

    const open = (sealed: string, slot: string): string | undefined => (vault.ok ? unseal(vault.keys, sealed, secretContextOf(config.tenantId, id, slot)) : undefined);
    // ⚠ 저장할 때의 이름 · 호스트 규칙을 실을 때 한 번 더 건다(규칙이 생기기 전의 줄 · DB 에 바로 적힌 줄)
    const env = stored.env_vars.flatMap(({ name, sealed }): Array<[string, string]> =>
    {
        const value = envNameUsable(name) ? open(sealed, `env:${name}`) : undefined;

        return value === undefined ? [] : [[name, value]];
    });
    const headers = stored.network.flatMap(({ host, header, sealed }) =>
    {
        const value = secretHostUsable(host, validHost) ? open(sealed, `host:${host}`) : undefined;

        return value === undefined ? [] : [{ host, header, value }];
    });

    return { env: Object.fromEntries(env), headers };
};

/**
 * 자리의 환경이 든 비밀(2026-11-08). 자리의 환경은 규격과 같다: 고용한 에이전트의 컴퓨터가 뜬 환경, 컴퓨터가 없으면 고용한 에이전트가 가리키는 환경,
 * 환경이 적히지 않은 고용한 에이전트와 고용한 에이전트 없는 세션은 실행 주체의 기본 환경이다(`environmentOfTurn`, 실행 주체가 없으면 비밀이 없다).
 * 비밀은 규격의 사본에 들지 않아(값을 컴퓨터 줄에 남기지 않는다) 그 환경의 지금 비밀을 푼다.
 *
 * ⚠ **싣는지는 도메인의 `carriesEnvironmentSecrets` 하나가 정한다**(보안 리뷰 2026-11-19). 그 턴의 실행 주체가 환경의 주인이고, 그 턴을 시작한
 *    사람(`starter`, 그 턴을 연 말의 말한 이, 사람 없이 시작한 턴이면 `undefined`)이 있으면 실행 주체와 같으며, 그 자리에서 턴을 시작하는
 *    사람이 실행 주체 하나뿐일 때(프로젝트 채널 · 사람이 연 세션, 고용한 에이전트에 적힌 환경이면 사람 없이 연 그 프로젝트를 맡은 고용한 에이전트의 세션도)만
 *    싣는다. 팀 채널 세션에는 싣지 않는다. 싣지 않아도 턴은 그 환경의 설정 · 컴퓨터로 돈다(`seatComputer`).
 * ⚠ 비밀이 없으면 `undefined` 다. 푼 값은 어댑터에만 넘기고 로그 · 이벤트에 싣지 않는다.
 */
export const seatSecrets = async (deployment: AgentInstance | undefined, seat: SessionSeat, starter: string | undefined, config: KernelConfig): Promise<OpenedEnvironmentSecrets | undefined> =>
{
    // ⚠ 환경이 적히지 않은 고용한 에이전트의 컴퓨터는 기본 설정으로 떠 있다. 그 턴의 비밀은 컴퓨터가 아니라 실행 주체의 기본 환경에서 읽는다
    const computer = deployment?.environmentId === undefined ? undefined : await config.store.getComputer(config.tenantId, deployment.id);
    const booted = computer === undefined || computer.environmentId === NO_ENVIRONMENT ? undefined : computer.environmentId;
    const environment = booted === undefined ? await environmentOfTurn(deployment, config) : await config.store.getEnvironment(config.tenantId, booted);
    // ⚠ 자리 없이 연 고용한 에이전트의 세션은 그 고용한 에이전트가 맡은 프로젝트가 하나일 때 만든 사람만 턴을 시작한다(`runner.ts` 의 `projectOfSession` 과 같은 길)
    const unseated = deployment !== undefined && seat.channel === undefined && seat.openedBy === undefined;
    const projectRun = unseated && (await projectOfDeployment(deployment.id, config)) !== undefined;
    const turn = { runner: runnerOfCall(config), seat, ...(starter === undefined ? {} : { starter }), written: deployment?.environmentId !== undefined, projectRun };

    if (environment === undefined || environment.id === NO_ENVIRONMENT || !carriesEnvironmentSecrets(turn, environment))
    {
        return undefined;
    }

    const opened = await openEnvironmentSecrets(environment.id, config);

    return opened === undefined || (Object.keys(opened.env).length === 0 && opened.headers.length === 0) ? undefined : opened;
};
