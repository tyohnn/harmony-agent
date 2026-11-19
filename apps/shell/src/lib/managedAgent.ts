import { isManaged, type AgentConfig } from "@os-playground/agents";

/**
 * 하모니는 사람에게 에이전트 정의나 배포된 에이전트로 보이지 않는다(2026-11-19, 사람의 결정). 하모니는 운영이 중앙에서 만든 에이전트 하나이고
 * 프로젝트마다 코디네이터를 맡는다. 조직마다 에이전트 정의와 내부 줄(agent_instance)이 있지만, 세션 · 메모리 · 작업 폴더가 가리키는 구현일 뿐이다.
 *
 * ⚠ 관리 표시(`metadata` 의 `os.managed`)로 가른다. 표시는 운영이 세울 때만 붙고 조직은 붙이지 못한다(`definitionChange` 의 `forged`).
 */
type Definition = { readonly config: Pick<AgentConfig, "metadata"> };

/** 조직의 에이전트 정의 목록에서 운영이 관리하는 것(하모니)을 뺀다. 에이전트 탐색 · 멀티에이전트 · 배포하기의 선택지가 이 목록을 쓴다 */
export const orgDefinitions = <T extends Definition>(rows: ReadonlyArray<T>): ReadonlyArray<T> => rows.filter((row) => !isManaged(row.config));

/** 배포된 에이전트의 선택지에서 하모니의 내부 줄(agent_instance)을 뺀다. 팀에 더할 에이전트 같은 선택지에 하모니는 서지 않는다 */
export const deployedAgents = <T extends { readonly harmony?: boolean }>(choices: ReadonlyArray<T>): ReadonlyArray<T> => choices.filter((choice) => choice.harmony !== true);

/** 운영이 관리하는 에이전트 정의인가. 하모니의 에이전트 정의 주소를 열면 상세 대신 빈 화면이 선다 */
export const isManagedDefinition = (row: Definition): boolean => isManaged(row.config);

/** 하모니의 에이전트 정의 · 배포된 에이전트의 주소를 열었을 때 서는 빈 화면의 글 */
export const MANAGED_AGENT_NOTICE = { title: "하모니는 운영이 관리하는 에이전트예요", description: "프로젝트마다 코디네이터를 맡아요." } as const;
