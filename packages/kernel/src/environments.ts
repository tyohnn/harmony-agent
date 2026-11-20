import { randomUUID } from "node:crypto";

import {
    canEditSecrets,
    defaultEnvironmentDraft,
    envNameUsable,
    emptySecrets,
    environmentIssues,
    sealSecrets,
    secretHostUsable,
    secretIssues,
    sameJson,
    secretsChanged,
    specOf,
    validHost,
    type Environment,
    type EnvironmentDraft,
    type EnvironmentIssue,
    type AgentInstance,
    type StoredEnvironmentSecrets,
} from "@os-playground/agents";

import { openVault } from "./app-auth/credentials";
import { type KernelConfig } from "./config";
import { isManagedDeployment } from "./managed";
import { controlsDeployment, controlsDeployments } from "./project-control";
import { seal, unseal } from "./vault";

/**
 * 환경(13단계 가운데 샌드박스 없이 하는 몫). Managed Agents 의 Environment 처럼 따로 있는 객체이고, 고용한 에이전트가 환경을 가리킨다. 세션은 그
 * 세션이 실행된 환경을 적는다: 고용한 에이전트가 연 세션은 그 고용한 에이전트의 컴퓨터가 뜬 환경을(`session-spec.ts`), 고용한 에이전트 없는 세션은 조직의 기본 환경을 적는다.
 *
 * ⚠ 조직은 호출한 쪽이 경계에서 넘긴 설정(`config.tenantId`)이다(12단계). 사람이면 관문이, 시스템이면 DB 의 줄이 정했다.
 * ⚠ **기본 환경은 처음 호출할 때 선다**(`defaultEnvironmentOf`). 조직을 세우는 자리(로컬 테넌트 · 템플릿을 넣는 조직)가 여럿이라 그 자리마다
 *    호출하지 않고, 기본 환경이 필요한 곳(고용한 에이전트 없는 세션 · 환경을 선택하지 않은 고용 · 목록)에서 세운다. DB 가 조직마다 하나로 지킨다.
 * ⚠ 검사(`environmentIssues`)에 걸리면 만들지도 고치지도 않고 고칠 곳을 돌려준다. Managed Agents 가 400 으로 막는 자리다.
 * ⚠ 환경을 고쳐도 이미 떠 있는 컴퓨터는 그대로다. 옛 설정인지는 `computers.ts` 가 알린다.
 */

/** 조직의 기본 환경. 없으면 이때 세운다 */
export const defaultEnvironmentOf = async (config: KernelConfig, now: Date = new Date()): Promise<Environment> =>
    (await config.store.defaultEnvironment(config.tenantId))
    ?? config.store.ensureDefaultEnvironment(config.tenantId, { ...defaultEnvironmentDraft(), id: randomUUID(), now: now.toISOString() });

/** 조직의 환경. 기본 환경을 먼저 세우고, 만든 차례로 준다 */
export const listEnvironments = async (config: KernelConfig): Promise<ReadonlyArray<Environment>> =>
{
    await defaultEnvironmentOf(config);

    return config.store.listEnvironments(config.tenantId);
};

export const getEnvironment = async (id: string, config: KernelConfig): Promise<Environment | undefined> => config.store.getEnvironment(config.tenantId, id);

/** 고용한 에이전트가 가리키는 환경. 비었으면(파일 DB 의 옛 줄) 조직의 기본 환경이다 */
export const environmentOfDeployment = async (deployment: Pick<AgentInstance, "environmentId">, config: KernelConfig): Promise<Environment> =>
    (deployment.environmentId === undefined ? undefined : await config.store.getEnvironment(config.tenantId, deployment.environmentId)) ?? defaultEnvironmentOf(config);

/** 컴퓨터가 없을 때 세션이 적을 환경. 고용한 에이전트가 연 세션은 그 고용한 에이전트가 가리키는 환경이고, 고용한 에이전트 없는 세션은 조직의 기본 환경이다 */
export const environmentForSession = async (config: KernelConfig, instanceId?: string): Promise<string> =>
{
    const deployment = instanceId === undefined ? undefined : await config.store.getAgentInstance(config.tenantId, instanceId);

    return deployment?.environmentId ?? (await defaultEnvironmentOf(config)).id;
};

/** 새 고용한 에이전트가 가리킬 수 있는 환경인지. 없거나 보관했으면 그 이유이다 */
export type EnvironmentChoice = { readonly kind: "usable"; readonly environment: Environment } | { readonly kind: "missing" } | { readonly kind: "archived" };

export const chooseEnvironment = async (id: string | undefined, config: KernelConfig): Promise<EnvironmentChoice> =>
{
    const environment = id === undefined ? await defaultEnvironmentOf(config) : await config.store.getEnvironment(config.tenantId, id);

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
    | { readonly kind: "secrets_forbidden" }
    | { readonly kind: "view-only" };

/** 호출한 사람이 이 환경의 비밀을 바꿀 수 있는지. 조직의 소유자와 만든 사람이다(`canEditSecrets`) */
export const secretsEditable = (environment: Pick<Environment, "createdBy">, config: KernelConfig): boolean =>
    canEditSecrets(config.principal.kind === "person" ? config.principal : undefined, environment.createdBy);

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

/** 환경을 만든다. 검사에 걸리면 만들지 않고 고칠 곳을 돌려준다 */
export const createEnvironment = async (draft: EnvironmentDraft, config: KernelConfig, now: Date = new Date()): Promise<EnvironmentWrite> =>
{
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

    const createdBy = config.principal.kind === "person" ? config.principal.userId : undefined;

    return {
        kind: "saved",
        environment: await config.store.createEnvironment(config.tenantId, {
            ...fields,
            id,
            now: now.toISOString(),
            ...(sealed.secrets === undefined ? {} : { sealedSecrets: sealed.secrets }),
            ...(createdBy === undefined ? {} : { createdBy }),
        }),
    };
};

/**
 * 환경을 고친다. 받은 초안 전체로 바꾸고, 설명을 비우면 삭제한다. 검사에 걸리면 고치지 않고 고칠 곳을, 보관한 환경이면 `archived` 를,
 * 없는 환경이면 `undefined` 를 돌려준다.
 *
 * ⚠ 버전이 없어서 그 자리에서 바뀐다. 이 환경으로 떠 있는 컴퓨터는 옛 설정이 되고 화면이 알린다.
 * ⚠ 호스팅을 다른 값으로 보내면 `hosting_locked` 로 거절한다. 메타데이터는 받은 것으로 통째로 바꾼다(비우면 삭제한다).
 * ⚠ **이 환경을 가리키는 고용한 에이전트 가운데 하나라도 다른 사람이 만든 프로젝트의 코디네이터면 컴퓨터(금고 줄 `app_credentials` 포함)와 설정(네트워크 · 패키지)을
 *    바꾸지 못한다**(`view-only`, 보안 리뷰 2026-11-18). 그 고용한 에이전트의 턴은 만든 사람의 연결로 돌아서, 바꾸면 남이 그 턴이 싣는 금고 줄과 나가는 길을 정한다.
 *    이름 · 설명 · 메타데이터는 턴이 실행되는 모습을 바꾸지 않아 막지 않는다. 두 사람의 프로젝트가 함께 가리키는 환경은 누구도 바꾸지 못하니 고용한 에이전트를 나눈다.
 */
export const updateEnvironment = async (id: string, draft: EnvironmentDraft, config: KernelConfig, now: Date = new Date()): Promise<EnvironmentWrite | "archived" | undefined> =>
{
    const clean = trimmed(draft);
    const issues = environmentIssues(clean);

    if (issues.length > 0)
    {
        return { kind: "invalid", issues };
    }

    // ⚠ 호스팅은 만든 뒤에 바꾸지 못한다. 적지 않은 것(`undefined`)은 지금 것을 그대로 두는 뜻이다
    const current = await config.store.getEnvironment(config.tenantId, id);

    if (current !== undefined && clean.hosting !== undefined && clean.hosting !== current.hosting)
    {
        return { kind: "invalid", issues: [{ kind: "hosting_locked", at: "hosting" }] };
    }

    if (current !== undefined && !sameJson(specOf(current), specOf(clean)) && !await controlsDeployments((await environmentDeployments(current, config)).map((deployment) => deployment.id), config))
    {
        return { kind: "view-only" };
    }

    const existing = current === undefined ? emptySecrets() : ((await config.store.environmentSecrets(config.tenantId, id)) ?? emptySecrets());

    // ⚠ 비밀은 소유자와 만든 사람만 바꾼다. 양식은 늘 비밀 전체를 보내므로, 바꾸지 않은 비밀은 누구에게나 받는다
    if (current !== undefined && secretsChanged(clean.secrets, existing) && !secretsEditable(current, config))
    {
        return { kind: "secrets_forbidden" };
    }

    const sealed = current === undefined ? { kind: "sealed" as const, secrets: undefined } : sealDraft(clean, id, existing, config);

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

/** 보관한다. 읽기만 하고 새 고용한 에이전트가 가리키지 못한다. 이미 가리키는 고용한 에이전트와 세션은 그대로 간다. 기본 환경은 `default` 다 */
export const archiveEnvironment = async (id: string, config: KernelConfig, now: Date = new Date()): Promise<Environment | "default" | undefined> =>
    config.store.archiveEnvironment(config.tenantId, id, now.toISOString());

/** 삭제한다. 가리키는 고용한 에이전트나 세션이 있으면 `in_use`, 기본 환경이면 `default` 다 */
export const deleteEnvironment = async (id: string, config: KernelConfig): Promise<"deleted" | "in_use" | "default" | undefined> =>
    config.store.deleteEnvironment(config.tenantId, id);

/** 이 환경을 가리키는 고용한 에이전트. 환경을 적지 않은 옛 고용한 에이전트는 기본 환경의 고용한 에이전트로 센다 */
export const environmentDeployments = async (environment: Pick<Environment, "id" | "isDefault">, config: KernelConfig): Promise<ReadonlyArray<AgentInstance>> =>
    (await config.store.listAgentInstances(config.tenantId)).filter((deployment) => (deployment.environmentId === undefined ? environment.isDefault : deployment.environmentId === environment.id));

export type DeploymentEnvironmentResult = AgentInstance | "archived" | "managed" | "view-only" | "environment_missing" | "environment_archived" | undefined;

/**
 * 고용한 에이전트가 가리키는 환경을 바꾼다. 보관한 고용한 에이전트는 `archived`, 하모니의 내부 줄(agent_instance)은 `managed`, 없거나 보관한 환경은 그 이유이다.
 *
 * ⚠ 떠 있는 컴퓨터는 바뀌지 않는다. 다시 띄우기 전까지 옛 환경으로 떠 있고, 화면이 알린다.
 */
export const setDeploymentEnvironment = async (id: string, environmentId: string, config: KernelConfig, now: Date = new Date()): Promise<DeploymentEnvironmentResult> =>
{
    if (await isManagedDeployment(id, config))
    {
        return "managed";
    }

    // ⚠ 다른 사람이 만든 프로젝트를 맡은 고용한 에이전트는 만든 사람만 움직인다(`controlsDeployment`, 2026-11-18)
    if (!await controlsDeployment(id, config))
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
 * 자리의 환경이 든 비밀(2026-11-08). 자리의 환경은 규격과 같다: 고용한 에이전트의 컴퓨터가 뜬 환경, 컴퓨터가 없으면 고용한 에이전트가 가리키는 환경, 고용한 에이전트 없는 세션은 조직의 기본 환경.
 * 비밀은 규격의 사본에 들지 않아(값을 컴퓨터 줄에 남기지 않는다) 그 환경의 지금 비밀을 푼다.
 *
 * ⚠ 비밀이 없으면 `undefined` 다. 푼 값은 어댑터에만 넘기고 로그 · 이벤트에 싣지 않는다.
 */
export const seatSecrets = async (deployment: AgentInstance | undefined, config: KernelConfig): Promise<OpenedEnvironmentSecrets | undefined> =>
{
    const computer = deployment === undefined ? undefined : await config.store.getComputer(config.tenantId, deployment.id);
    const environmentId = computer?.environmentId ?? (deployment === undefined ? (await defaultEnvironmentOf(config)).id : (await environmentOfDeployment(deployment, config)).id);
    const opened = await openEnvironmentSecrets(environmentId, config);

    return opened === undefined || (Object.keys(opened.env).length === 0 && opened.headers.length === 0) ? undefined : opened;
};
