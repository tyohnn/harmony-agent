import type { Computer, NewComputer } from "./computer";
import type { CloudConfig, ComputerSpec, Environment, EnvironmentDraft } from "./environment";
import type { Metadata } from "./environment-metadata";
import type { StoredEnvironmentSecrets } from "./environment-secrets";

/** 환경을 만들 때 받는 칸. 비밀은 커널이 봉인한 모양(`sealedSecrets`)으로 넘기고, 초안의 `secrets`(값이 든 모양)는 DB 가 읽지 않는다 */
export type NewEnvironment = EnvironmentDraft & { readonly id: string; readonly now: string; readonly sealedSecrets?: StoredEnvironmentSecrets; readonly createdBy: string };

/** 환경의 고칠 칸. 받은 칸만 바꾼다. 설명을 `null` 로 주면 삭제한다 */
export interface EnvironmentPatch
{
    readonly name?: string;
    readonly description?: string | null;
    readonly config?: CloudConfig;
    readonly computer?: ComputerSpec;
    /** 받으면 통째로 바꾼다. 호스팅은 만든 뒤 바꾸지 못해 칸이 없다 */
    readonly metadata?: Metadata;
    /** 받으면 통째로 바꾼다. 커널이 봉인한 모양이다 */
    readonly sealedSecrets?: StoredEnvironmentSecrets;
}

/**
 * Store 포트 가운데 환경과 고용한 에이전트의 컴퓨터(13단계). `Store` 가 이 포트를 함께 든다.
 */
export interface EnvironmentStore
{
    /**
     * 환경(13단계). Managed Agents 의 Environment 처럼 따로 있는 객체이고 고용한 에이전트 · 세션이 가리킨다. 버전이 없어서 고치면 그 자리에서 바뀐다.
     * 목록은 만든 차례다
     */
    createEnvironment(tenantId: string, environment: NewEnvironment): Promise<Environment>;
    /**
     * 사람의 기본 환경을 세운다(2026-11-19). 그 사람(`environment.createdBy`)의 것이 이미 있으면 받은 칸은 버리고 있던 것을 돌려준다.
     * (조직, 사람)마다 하나다
     */
    ensureDefaultEnvironment(tenantId: string, environment: NewEnvironment): Promise<Environment>;
    defaultEnvironment(tenantId: string, createdBy: string): Promise<Environment | undefined>;
    /** 번호로 읽는다. 조직으로만 좁힌다: 고용한 에이전트의 턴은 실행하는 사람과 상관없이 그 고용한 에이전트에 적힌 환경을 읽는다. 사람에게 보일지는 커널이 정한다 */
    getEnvironment(tenantId: string, id: string): Promise<Environment | undefined>;
    /** 그 사람이 만든 환경. 만든 차례다 */
    listEnvironments(tenantId: string, createdBy: string): Promise<ReadonlyArray<Environment>>;
    /** 받은 칸만 바꾸고 고친 때를 적는다. 보관한 환경은 읽기만 해서 `archived` 다 */
    updateEnvironment(tenantId: string, id: string, patch: EnvironmentPatch, now: string): Promise<Environment | "archived" | undefined>;
    /** 보관한다. 이미 보관했으면 처음 보관한 때를 둔다. 기본 환경은 보관하지 못해 `default` 다 */
    archiveEnvironment(tenantId: string, id: string, now: string): Promise<Environment | "default" | undefined>;
    /** 삭제한다. 가리키는 고용한 에이전트나 세션이 있으면 `in_use`, 기본 환경이면 `default` 다(Managed Agents 는 가리키는 세션이 없을 때만 삭제한다) */
    deleteEnvironment(tenantId: string, id: string): Promise<"deleted" | "in_use" | "default" | undefined>;
    /**
     * 환경의 봉인한 비밀(2026-11-08). DB 는 풀지 않고 받은 그대로 돌려준다. 환경을 읽는 다른 연산은 이름 · 호스트 · 헤더만 싣는다.
     * 그 테넌트에 없는 환경이면 `undefined`, 비밀이 없으면 빈 목록이다
     */
    environmentSecrets(tenantId: string, id: string): Promise<StoredEnvironmentSecrets | undefined>;

    /** 고용한 에이전트의 컴퓨터를 적는다. 고용한 에이전트마다 한 줄이라 다시 적으면 바꾼다. 그 테넌트에 없는 고용한 에이전트면 `undefined` 다 */
    saveComputer(tenantId: string, computer: NewComputer): Promise<Computer | undefined>;
    getComputer(tenantId: string, deploymentId: string): Promise<Computer | undefined>;
}
