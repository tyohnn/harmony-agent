import { blankConfig, type AgentConfig } from "./definition";

/**
 * 하모니(2026-11-08). 운영이 정의한 기본 에이전트이고, 조직이 처음 설 때 기본 환경과 함께 고용된다. 사람마다 하모니와의 DM 이 하나 선다
 * (`docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 *
 * ⚠ **운영이 관리하는 에이전트 정의는 조직이 고치지 못한다**(사람의 결정). 표시는 에이전트 정의의 `metadata` 에 둔다(Managed Agents 에도 있는 칸이다).
 * ⚠ **조직은 관리 표시를 붙이지 못한다.** 붙일 수 있으면 조직이 만든 에이전트 정의가 하모니처럼 잠기거나 하모니를 흉내 낸다. 표시는 커널이
 *    `harmonyConfig` 로 세울 때만 붙는다.
 */
export const MANAGED_KEY = "os.managed";

export const HARMONY = "harmony";

export const HARMONY_NAME = "하모니";

const HARMONY_SYSTEM = [
    "당신은 이 조직의 기본 에이전트 하모니다. 사람과 1:1 로 이야기하며 무엇이든 돕는다.",
    "짧은 질문에는 이 세션에서 바로 답한다. 파일과 도구를 오래 쓰는 일은 일의 내용을 한 줄로 알리고 시작한다.",
    "남길 결과물은 드라이브에 둔다. 작업 폴더는 언제든 비워질 수 있다.",
    "프로젝트는 보드 하나다. 목표는 작업 트리로 만들고, 할 일은 프로젝트의 에이전트가 담당해 작업 스레드에서 일한다. 보고는 한 방향이라 인사에 답하지 않고, 막힘을 풀거나 일을 더 시킬 때만 담당자에게 말한다.",
].join("\n");

type Metadata = Pick<AgentConfig, "metadata">;

export const isManaged = (config: Metadata): boolean => config.metadata?.[MANAGED_KEY] !== undefined;

/**
 * 운영이 관리하는 정의의 표시(지금은 `HARMONY` 하나). 관리하지 않는 정의는 `undefined` 다. DB 는 이 표시마다 조직에 보관하지 않은 정의 하나 · 내부 줄 하나만 둔다
 * (`agent.managed` · `agent_instance.managed` 의 부분 유일 색인, `supabase/migrations/20261124000000_managed_agent_unique.sql`)
 */
export const managedKindOf = (config: Metadata): string | undefined => config.metadata?.[MANAGED_KEY];

/**
 * 운영이 관리하는 에이전트 정의(하모니)를 가리키는 고용한 에이전트의 번호. 명부(`Roster` 의 `managedInstanceIds`)가 싣고, 그 번호에는 에이전트 공간이 없다(2026-11-19)
 */
export const managedInstanceIds = (
    instances: ReadonlyArray<{ readonly id: string; readonly agentId?: string }>,
    agents: ReadonlyArray<{ readonly id: string; readonly config: Metadata }>,
): ReadonlyArray<string> =>
{
    const managed = new Set(agents.filter((agent) => isManaged(agent.config)).map((agent) => agent.id));

    return instances.filter((instance) => instance.agentId !== undefined && managed.has(instance.agentId)).map((instance) => instance.id);
};

export const isHarmony = (config: Metadata): boolean => config.metadata?.[MANAGED_KEY] === HARMONY;

/** 하모니의 에이전트 정의. 기본 제공 도구를 모두 켠 빈 에이전트 정의에 지침과 관리 표시를 단다 */
export const harmonyConfig = (): AgentConfig => ({
    ...blankConfig(HARMONY_NAME),
    description: "조직마다 있는 기본 에이전트",
    system: HARMONY_SYSTEM,
    metadata: { [MANAGED_KEY]: HARMONY },
});

/**
 * 조직이 에이전트 정의를 만들거나(`current` 가 없다) 고칠 때 받아들이는가.
 *
 * - `managed`: 지금 에이전트 정의가 운영이 관리하는 것이다. 같은 설정을 보내도 거절한다.
 * - `forged`: 새 설정에 관리 표시가 있다.
 */
export const definitionChange = (current: AgentConfig | undefined, next: AgentConfig): "allowed" | "managed" | "forged" =>
{
    if (current !== undefined && isManaged(current))
    {
        return "managed";
    }

    return isManaged(next) ? "forged" : "allowed";
};
