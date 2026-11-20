import type { Environment } from "./environment";
import type { StoredEnvironmentSecrets } from "./environment-secrets";
import type { LedgerState } from "./ledger";

/**
 * 주인 없는 환경 줄을 걷기(2026-11-19, 환경은 사람의 것). 파일 DB 가 열 때마다 호출하고, Postgres 는 같은 일을 마이그레이션
 * (`20261119010000_person_environment.sql`)이 한다.
 *
 * ⚠ 걷는 줄은 조직의 기본 환경이던 줄과 만든 사람 칸이 생기기 전의 줄이다. 그 환경의 봉인한 비밀도 함께 걷는다.
 * ⚠ 그 환경을 가리키던 배포된 에이전트 · 세션은 환경 칸을 비운다. 그 배포된 에이전트의 턴은 실행 주체의 기본 환경으로 돈다(커널의 `environmentOfTurn`).
 * ⚠ 두 번 호출해도 같다. 걷은 줄은 다음 쓰기에서 파일에서도 사라진다.
 */
type LegacyEnvironment = Omit<Environment, "createdBy"> & { readonly createdBy?: string };

/** 환경 줄이 걸린 파일 DB 의 칸. 만든 사람 칸이 없는 옛 줄도 받는다 */
export interface EnvironmentLedgerRows
{
    readonly environments: Readonly<Record<string, LegacyEnvironment>>;
    readonly environmentSecrets: Readonly<Record<string, StoredEnvironmentSecrets>>;
    readonly agentInstances: LedgerState["agentInstances"];
    readonly sessions: LedgerState["sessions"];
}

const owned = (row: LegacyEnvironment): row is Environment => row.createdBy !== undefined && row.createdBy !== "";

/** 걷은 환경을 가리키던 칸을 비운다 */
const unpoint = <T extends { readonly environmentId?: string }>(rows: Readonly<Record<string, T>>, kept: ReadonlySet<string>, without: (row: T) => T): Record<string, T> =>
    Object.fromEntries(Object.entries(rows).map(([key, row]) => [key, row.environmentId === undefined || kept.has(row.environmentId) ? row : without(row)]));

export const withOwnedEnvironments = (ledger: EnvironmentLedgerRows): Pick<LedgerState, "environments" | "environmentSecrets" | "agentInstances" | "sessions"> =>
{
    const environments = Object.fromEntries(Object.entries(ledger.environments).flatMap(([key, row]) => (owned(row) ? [[key, row]] : [])));
    const kept = new Set(Object.keys(environments));

    return {
        environments,
        environmentSecrets: Object.fromEntries(Object.entries(ledger.environmentSecrets).filter(([key]) => kept.has(key))),
        agentInstances: unpoint(ledger.agentInstances, kept, ({ environmentId: _gone, ...rest }) => rest),
        sessions: unpoint(ledger.sessions, kept, ({ environmentId: _gone, ...rest }) => rest),
    };
};
