import { CloudConfig, ComputerSpec, EnvironmentDraft } from "./environment";
import type { DeploymentStatus, HookTarget, PausedReason } from "./deployment";

/**
 * 인스턴스(고용). 화면에서는 Managed Agents 처럼 「배포」라고 부른다(사람의 요청). 칸도 배포의 것을 따른다: 에이전트와 고정한
 * 버전(없으면 최신) · 초기 메시지 · 예산 · 일정(cron). 여기에 우리 것인 홈 폴더와 메모리 저장소를 더한다.
 */
export interface Instance
{
    readonly id: string;
    readonly tenantId: string;
    readonly agentId: string;
    /** 고정한 정의의 버전. 없으면 세션을 열 때의 최신 버전을 쓴다 */
    readonly agentVersion?: number;
    /** 실행마다 에이전트에게 보내는 첫 말(Managed Agents 의 initial_events 의 user.message) */
    readonly initialMessage?: string;
    /** 한 세션의 예산(달러). 넘으면 세션을 멈춘다 */
    readonly budgetUsd?: number;
    /** 일정 실행. IANA 시간대의 벽시계로 맞춘다(`cron.ts`) */
    readonly schedule?: { readonly type: "cron"; readonly expression: string; readonly timezone: string };
    /** 처음에는 활성이다. 멈추면 일정과 웹훅이 깨우지 않고, 보관하면 더 바꾸지 못한다 */
    readonly status: DeploymentStatus;
    readonly pausedReason?: PausedReason;
    /** 상태를 마지막으로 바꾼 때. 되살린 뒤에는 그다음 예약 시각부터 돈다 */
    readonly statusChangedAt?: string;
    /** 웹훅이 오면 새 세션을 열지, 마지막 세션에 이어 말할지 */
    readonly hookTarget: HookTarget;
    readonly name: string;
    /**
     * 배포가 가리키는 환경. 컴퓨터의 규격이다. 같은 정의라도 배포마다 다른 환경을 줄 수 있다(에이전트는 환경을 가리키지 않는다).
     * 비었으면 조직의 기본 환경이다(파일 장부의 옛 줄 · 환경 없이 고용한 줄)
     */
    readonly environmentId?: string;
    /** 인스턴스의 홈 폴더. 세션마다 새로 펼치지 않고 같은 폴더에서 일한다 */
    readonly home: string;
    readonly memoryStoreId: string;
    readonly hiredAt: string;
}

/** 고용할 때 받는 칸. 상태는 활성으로 서고, 웹훅은 고르지 않으면 새 세션을 연다 */
export type NewInstance = Omit<Instance, "tenantId" | "status" | "pausedReason" | "statusChangedAt" | "hookTarget"> & { readonly hookTarget?: HookTarget };

export interface InstancePatch
{
    readonly status?: DeploymentStatus;
    /** `null` 이면 까닭을 지운다 */
    readonly pausedReason?: PausedReason | null;
    readonly hookTarget?: HookTarget;
    /** 가리킬 환경을 바꾼다. 그 테넌트의 보관하지 않은 환경이어야 한다 */
    readonly environmentId?: string;
}

/** 환경을 만들 때 받는 칸 */
export type NewEnvironment = EnvironmentDraft & { readonly id: string; readonly now: string };

/** 환경의 고칠 칸. 받은 칸만 바꾼다. 설명을 `null` 로 주면 지운다 */
export interface EnvironmentPatch
{
    readonly name?: string;
    readonly description?: string | null;
    readonly config?: CloudConfig;
    readonly computer?: ComputerSpec;
}
