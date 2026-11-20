import type { Agent, AgentConfig, AgentVersion } from "./definition";
import type { TeamTemplate, Template, TemplateRecord, TemplateVersion } from "./template";

/**
 * Store 포트 가운데 에이전트 정의(에이전트)와 팀 템플릿. 둘 다 고치면 버전이 오른다. `Store` 가 이 포트를 함께 든다.
 */
export interface DefinitionStore
{
    /** 만든 사람(`createdBy`)을 비우는 것은 운영이 관리하는 정의(하모니)뿐이다(2026-11-20). 커널의 `createAgent` 는 사람 없이 만들지 않는다 */
    createAgent(tenantId: string, agent: { readonly id: string; readonly config: AgentConfig; readonly now: string; readonly createdBy?: string }): Promise<Agent>;
    /** 바꾸면 새 버전을, 바뀐 것이 없으면 지금을, 버전이 어긋나면 `conflict` 를 돌려준다 */
    updateAgent(tenantId: string, id: string, config: AgentConfig, now: string, expectedVersion?: number): Promise<Agent | "conflict" | undefined>;
    /**
     * 에이전트 정의를 보관한다. 이미 보관한 에이전트 정의는 그대로 돌려준다(보관한 시각을 다시 쓰지 않는다). 보관은 끝이라 되돌리는 길이 없다(Managed Agents 와 같다).
     * 없는 에이전트 정의나 남의 에이전트 정의면 `undefined` 다. 보관해도 버전의 내력과 고용한 에이전트는 삭제하지 않는다.
     */
    archiveAgent(tenantId: string, id: string, now: string): Promise<Agent | undefined>;
    getAgent(tenantId: string, id: string): Promise<Agent | undefined>;
    getAgentVersion(tenantId: string, id: string, version: number): Promise<AgentVersion | undefined>;
    /** 만든 차례다. `createdBy` 를 주면 그 사람이 만든 정의만 돌려준다(2026-11-20) */
    listAgents(tenantId: string, createdBy?: string): Promise<ReadonlyArray<Agent>>;
    listAgentVersions(tenantId: string, id: string): Promise<ReadonlyArray<AgentVersion>>;

    createTemplate(tenantId: string, template: { readonly id: string; readonly content: Template; readonly now: string }): Promise<TemplateRecord>;
    /** 바꾸면 새 버전을, 바뀐 것이 없으면 지금을, 버전이 어긋나면 `conflict` 를 돌려준다. 에이전트 정의의 고침과 같은 규칙이다 */
    updateTemplate(tenantId: string, id: string, content: Template, now: string, expectedVersion?: number): Promise<TemplateRecord | "conflict" | undefined>;
    getTemplate(tenantId: string, id: string): Promise<TemplateRecord | undefined>;
    getTemplateVersion(tenantId: string, id: string, version: number): Promise<TemplateVersion | undefined>;
    /** 만든 차례다. 템플릿마다 지금 버전의 내용을 준다 */
    listTemplates(tenantId: string): Promise<ReadonlyArray<TemplateRecord>>;
    listTemplateVersions(tenantId: string, id: string): Promise<ReadonlyArray<TemplateVersion>>;
    /** 팀이 실행되는 템플릿을 적는다. 이미 있으면 바꾼다. 그 테넌트의 팀 · 사람 · 고용한 에이전트(와 그 에이전트 정의)가 아니면 `undefined` 다 */
    setTeamTemplate(tenantId: string, link: Omit<TeamTemplate, "tenantId">): Promise<TeamTemplate | undefined>;
    getTeamTemplate(tenantId: string, teamId: string): Promise<TeamTemplate | undefined>;
}
