import { canonicalJson, sameJson } from "./definition";
import type { CloudConfig, ComputerSpec, Environment } from "./environment";

/**
 * 배포된 에이전트의 컴퓨터. 배포된 에이전트 하나에 컴퓨터 하나가 오래 서 있고, 그 규격이 환경이다(사람의 결정: 사람마다가 아니라 에이전트마다 규격이 나뉜 컴퓨터).
 *
 * ⚠ **환경에는 버전이 없어서, 컴퓨터가 어느 설정으로 떴는지를 사본으로 남긴다**(`spec`). Managed Agents 문서가 「환경을 자주 바꾸면
 *    어느 세션이 어떤 설정으로 실행됐는지 직접 기록하라」고 하는 자리다. 해시가 아니라 사본을 두어 무엇이 바뀌었는지까지 보인다.
 * ⚠ 이름과 설명은 설정이 아니다. 둘만 바꾸면 컴퓨터는 옛 설정이 아니다.
 * ⚠ `environmentId` 는 외래 키가 아니라 기록이다. 배포된 에이전트가 다른 환경을 가리키게 되어도 컴퓨터는 다시 뜨기 전까지 뜬 환경을 적어 둔다.
 */
export type ComputerHostKind = "local";

export type ComputerStatus = "running" | "stopped";

/** 컴퓨터가 뜬 설정. 환경의 Managed Agents 칸과 우리 칸을 함께 든다 */
export interface EnvironmentSpec
{
    readonly config: CloudConfig;
    readonly computer: ComputerSpec;
}

export interface Computer
{
    readonly tenantId: string;
    readonly deploymentId: string;
    /** 이 컴퓨터가 뜬 환경 */
    readonly environmentId: string;
    /** 컴퓨터를 세운 어댑터. 지금은 로컬(홈 폴더) 하나다 */
    readonly host: ComputerHostKind;
    /** 어댑터가 정한 자리. 로컬은 배포된 에이전트의 홈 폴더다 */
    readonly location: string;
    readonly status: ComputerStatus;
    readonly spec: EnvironmentSpec;
    /** 이 설정으로 뜬 때. 멈췄다 이어 쓰면 그대로 두고, 새 설정으로 다시 띄우면 바뀐다 */
    readonly bootedAt: string;
    readonly updatedAt: string;
}

export type NewComputer = Omit<Computer, "tenantId">;

export const specOf = (environment: Pick<Environment, "config" | "computer">): EnvironmentSpec => ({ config: environment.config, computer: environment.computer });

/**
 * 컴퓨터가 뜬 설정을 한 줄의 글로 옮긴다. 칸의 차례와 비운 칸이 달라도 같은 설정이면 같은 글이다. 커널이 이 글의 해시를 세션의 머리에
 * 남겨, 컴퓨터를 다시 띄운 뒤에도 지난 세션이 어느 설정으로 실행됐는지 가린다(`docs/decisions/2026-11-05-환경은-Managed-Agents-모양을-따르고-배포가-가리킨다.md`).
 */
export const specText = (spec: EnvironmentSpec): string => canonicalJson(spec);

/**
 * 컴퓨터가 지금 환경과 맞는지. `current` 는 맞고, `changed` 는 그 환경의 설정이 바뀌었으며, `moved` 는 배포된 에이전트가 다른 환경을 가리킨다.
 * 칸의 차례와 비운 칸은 보지 않는다(`sameJson`).
 */
export type ComputerDrift = "current" | "changed" | "moved";

export const computerDrift = (computer: Pick<Computer, "environmentId" | "spec">, environment: Pick<Environment, "id" | "config" | "computer">): ComputerDrift =>
{
    if (computer.environmentId !== environment.id)
    {
        return "moved";
    }

    return sameJson(computer.spec, specOf(environment)) ? "current" : "changed";
};

/** 설정에서 바뀐 자리. 화면이 「무엇이 바뀌었는지」를 적는다 */
export type SpecPart = "networking" | "packages" | "resources" | "app_credentials" | "repository";

export const driftedParts = (before: EnvironmentSpec, after: EnvironmentSpec): ReadonlyArray<SpecPart> =>
    ([
        ["networking", before.config.networking, after.config.networking],
        ["packages", before.config.packages ?? {}, after.config.packages ?? {}],
        ["resources", before.computer.resources, after.computer.resources],
        ["app_credentials", before.computer.app_credentials, after.computer.app_credentials],
        ["repository", before.computer.repository ?? null, after.computer.repository ?? null],
    ] as const).flatMap(([part, left, right]) => (sameJson(left, right) ? [] : [part]));
