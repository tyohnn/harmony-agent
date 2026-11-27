import type { AgendaStore } from "./store-agenda";
import type { AgentListingStore } from "./store-agent-listings";
import type { AgentMarketStore } from "./store-agent-market";
import type { AppLedgerStore } from "./store-apps";
import type { OrgSkillStore } from "./store-org-skills";
import type { BrowserStore } from "./store-browser";
import type { PermissionRuleStore } from "./store-permission-rules";
import type { ToggleStore } from "./store-toggles";
import type { ByteSweepStore } from "./store-byte-sweep";
import type { CaptureStore } from "./store-captures";
import type { DefinitionStore } from "./store-definitions";
import type { DeploymentStore } from "./store-deployments";
import type { DriveStore } from "./store-drive";
import type { DriveDownloadStore } from "./store-drive-downloads";
import type { EnvironmentStore } from "./store-environments";
import type { GithubInstallationStore } from "./store-github";
import type { InboxStore } from "./store-inbox";
import type { LinkPreferenceStore } from "./store-links";
import type { SkillListingStore } from "./store-skill-listings";
import type { SkillUsageStore } from "./store-skill-usage";
import type { WidgetCommentStore } from "./store-widget-comments";
import type { WidgetShareStore } from "./store-widget-shares";
import type { ToolPermissionStore } from "./store-tool-permissions";
import type { ConnectorConnectionStore } from "./store-connector-connections";
import type { MarketplaceStore } from "./store-marketplace";
import type { MemoryLedgerStore } from "./store-memories";
import type { OrganizationStore } from "./store-organization";
import type { ProjectStore } from "./store-projects";
import type { ProjectTriggerStore } from "./store-project-triggers";
import type { ProxyTurnStore } from "./store-proxy-turns";
import type { SessionRecordStore } from "./store-sessions";
import type { SystemTurnStore } from "./store-system-turns";
import type { TaskStore } from "./store-tasks";
import type { TenantLogStore } from "./store-tenant-log";
import type { TranscriptStore } from "./store-transcripts";
import type { WorkflowAppEventStore } from "./store-workflow-app-events";
import type { WorkflowTriggerStore } from "./store-workflow-triggers";
import type { WorkflowWaitStore } from "./store-workflow-waits";
import type { WorkflowStore } from "./store-workflows";

export type { Tenant, TenantRow } from "./store-organization";
export type { SessionRecord, NewSession, SessionPatch } from "./store-sessions";
export type { ProjectMessage, Project, NewDefaultProject, NewProject } from "./store-projects";
export type { NewEnvironment, EnvironmentPatch } from "./store-environments";
export type { AgentInstance, NewAgentInstance, AgentInstancePatch } from "./store-deployments";

/**
 * Store 포트. 커널이 세션 · 이벤트 · 프로젝트 · 에이전트 정의 · 인스턴스 · 메모리, 그리고 조직의 사람 · 드라이브 · 앱의 동의와 한 일 ·
 * 받은편지함 · 환경과 고용한 에이전트의 컴퓨터를 읽고 쓰는 연산이다.
 *
 * ⚠ **연산마다 메서드 하나다.** 구현은 셋이다: 메모리(`memoryStore`, 테스트의 기준), 파일(`.sessions/`, DB 없이 실행되는 개발),
 *    Postgres(Supabase). 계약 테스트 한 벌(`./contract`)이 셋을 함께 잰다.
 * ⚠ **읽기는 모두 테넌트로 좁힌다.** 다른 테넌트의 행은 없는 것으로 답한다(부재). Postgres 에서는 RLS 가 같은 규칙을 한 번 더 지킨다.
 * ⚠ 이벤트는 덧붙이기만 한다. 턴은 덧붙인 순서다.
 */
export interface Store extends
    OrganizationStore,
    SessionRecordStore,
    ProjectStore,
    ProjectTriggerStore,
    WorkflowStore,
    WorkflowWaitStore,
    WorkflowTriggerStore,
    WorkflowAppEventStore,
    DriveStore,
    DefinitionStore,
    EnvironmentStore,
    GithubInstallationStore,
    DeploymentStore,
    AgentListingStore,
    AgentMarketStore,
    AppLedgerStore,
    InboxStore,
    MemoryLedgerStore,
    MarketplaceStore,
    ConnectorConnectionStore,
    LinkPreferenceStore,
    WidgetCommentStore,
    SkillUsageStore,
    SkillListingStore,
    WidgetShareStore,
    ToolPermissionStore,
    BrowserStore,
    PermissionRuleStore,
    ToggleStore,
    AgendaStore,
    DriveDownloadStore,
    CaptureStore,
    OrgSkillStore,
    TranscriptStore,
    SystemTurnStore,
    ProxyTurnStore,
    TenantLogStore,
    TaskStore,
    ByteSweepStore
{
    readonly kind: "memory" | "file" | "postgres";
}
