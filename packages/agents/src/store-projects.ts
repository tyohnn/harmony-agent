import type { ChannelMessage, ChannelScope, ThreadClosure } from "./channel";
import type { Actor, AgentActor, ChannelVisibility, ProjectStaffing } from "./roster";

/**
 * 프로젝트 공간의 바이트를 어디에 두는가(2026-11-25, Higgs 연동). `native` 는 바이트 저장소, `higgs` 는 Higgs 다. 공간은 첫 쓰기 때 서므로
 * 자리를 바꾸면 두 곳에 쓰이게 된다.
 *
 * ⚠ DB 의 `os.project.drive_backend` 와 그 검사 제약 `project_drive_backend_check`(`20261125000000_higgs_drive.sql`)와 짝이다. 한쪽을 고치면 다른 쪽도 고친다.
 * ⚠ 프로젝트를 만들 때 적고 바꾸지 않는다. Postgres 는 트리거 `os.project_drive_backend_guard` 가 바꾸기를 거절한다.
 */
export const DRIVE_BACKENDS = ["native", "higgs"] as const;

export type DriveBackend = (typeof DRIVE_BACKENDS)[number];

export interface ProjectMessage
{
    readonly text: string;
    readonly threadId: string;
    readonly at: string;
}

/**
 * 프로젝트. 스레드 여럿과 코디네이터에게 한 말에, 코디네이터 에이전트 · 따로 초대한 이가 붙는다. 팀은 2026-11-20 에 걷었다.
 *
 * ⚠ **코디네이터는 늘 있고 고용한 에이전트다.** DB 는 코디네이터 없이 프로젝트를 만들지 않고, 사람으로 바꾸지도 비우지도 않는다
 *    (`docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md`).
 * ⚠ DB 는 공개 여부(`visibility`, 12b)를 늘 채워 돌려준다. 12b 전의 프로젝트는 공개다.
 * ⚠ 목적(`purpose`)은 칸이 없으면 아직 적은 적이 없는 것이고, 빈 글은 비운 것이다. DB 는 받은 글을 그대로 둔다.
 * ⚠ 규칙(`rules`, 2026-11-18)도 칸이 없으면 아직 적은 적이 없고 빈 목록은 비운 것이다. DB 는 받은 줄을 차례 그대로 두고, 상한은 도메인이 잰다.
 */
export interface Project extends ProjectStaffing
{
    readonly id: string;
    readonly tenantId: string;
    readonly name: string;
    /** 프로젝트 채널의 목적(200자). 없으면 아직 적은 적이 없다 */
    readonly purpose?: string;
    /** 프로젝트의 규칙(행동의 약속) 한 줄씩. 없으면 아직 적은 적이 없다(`definition-parts.ts` 의 `composeRules`) */
    readonly rules?: ReadonlyArray<string>;
    readonly createdAt: string;
    /**
     * 프로젝트를 만든 사람(2026-11-18). 그 프로젝트의 턴은 이 사람이 추가한 앱과 그 사람의 연결로 실행되고(`runnerOf`), 그 프로젝트를 다루는 사람도 이
     * 사람 하나다(`canControlProject`). 늘 있다
     */
    readonly createdBy: string;
    readonly pinned: boolean;
    /**
     * 그 사람의 기본 프로젝트면 `true` 다(2026-11-20, `default-project.ts`). 사람마다 하나이고 하모니와 이야기하는 자리라 지우거나 보관하지 못한다.
     * 다른 프로젝트에는 칸이 없다
     */
    readonly isDefault?: true;
    /**
     * 프로젝트 공간을 Higgs 에 두면 `higgs` 다(`DriveBackend`). 칸이 없으면 바이트 저장소(`native`)다. 만들 때 정하고 바꾸지 않는다
     */
    readonly driveBackend?: "higgs";
    readonly messages: ReadonlyArray<ProjectMessage>;
}

export interface NewProject
{
    readonly id: string;
    readonly name: string;
    readonly createdAt: string;
    /** 만든 사람. 그 조직의 사람이어야 한다. 사람 없이는 프로젝트를 만들지 않는다 */
    readonly createdBy: string;
    readonly pinned: boolean;
    /** 코디네이터 에이전트. 그 조직의 고용한 에이전트여야 한다 */
    readonly coordinator: AgentActor;
    /** 프로젝트 채널의 공개 여부. 주지 않으면 공개다 */
    readonly visibility?: ChannelVisibility;
    /** 프로젝트 채널의 목적. 주지 않으면 칸이 없다 */
    readonly purpose?: string;
    /** 프로젝트 공간을 어디에 두는가. 주지 않으면 `native` 다. 이때 한 번 적고 바꾸지 않는다 */
    readonly driveBackend?: DriveBackend;
}

/** 기본 프로젝트를 세울 때 넘기는 것(2026-11-20). 이름 · 코디네이터 · 공개 범위는 커널이 정하고, 만든 사람이 그 기본 프로젝트의 사람이다 */
export type NewDefaultProject = NewProject;

/**
 * Store 포트 가운데 프로젝트와 채널 본문 · 스레드의 끝남. `Store` 가 이 포트를 함께 든다.
 */
export interface ProjectStore
{
    /** 조직 밖의 코디네이터 · 만든 사람을 적었으면 열지 않고 `undefined` 를 돌려준다 */
    createProject(tenantId: string, project: NewProject): Promise<Project | undefined>;
    /**
     * 만든 사람(`createdBy`)의 기본 프로젝트를 돌려준다. 없으면 받은 것으로 세우고(`isDefault`), 있으면 받은 것을 버리고 있던 것을 돌려준다.
     * 사람마다 하나라 둘이 함께 불러도 하나만 선다. 조직 밖의 사람이나 코디네이터면 세우지 않고 `undefined` 다
     */
    ensureDefaultProject(tenantId: string, project: NewDefaultProject): Promise<Project | undefined>;
    getProject(tenantId: string, id: string): Promise<Project | undefined>;
    listProjects(tenantId: string): Promise<ReadonlyArray<Project>>;
    /** 이름 · 고정 · 목적 · 규칙을 고친다. 준 칸만 바꾼다. 드라이브를 어디에 두는지(`driveBackend`)는 바꾸지 않는다 */
    updateProject(tenantId: string, id: string, patch: { readonly name?: string; readonly pinned?: boolean; readonly purpose?: string; readonly rules?: ReadonlyArray<string> }): Promise<Project | undefined>;
    addProjectMessage(tenantId: string, projectId: string, message: ProjectMessage): Promise<Project | undefined>;
    /** 조직의 사람이나 에이전트를 따로 초대한다. 이미 초대했으면 그대로 둔다. 조직 밖의 이는 `undefined` 다 */
    inviteToProject(tenantId: string, projectId: string, invitee: Actor, now: string): Promise<Project | undefined>;
    /** 코디네이터 에이전트를 바꾼다. 비우지 못한다. 조직 밖의 고용한 에이전트는 `undefined` 다. 참여한 에이전트 가운데서 선택하는 일은 커널이 판정한다 */
    setProjectCoordinator(tenantId: string, projectId: string, coordinator: AgentActor): Promise<Project | undefined>;
    /**
     * 따로 초대한 에이전트를 프로젝트에서 뺀다(2026-11-18). 그 에이전트의 트리거 줄도 함께 지운다. 초대하지 않았으면 그대로 둔다.
     * 그 테넌트에 없는 프로젝트면 `undefined` 다. 코디네이터인지는 커널이 판정한다
     */
    removeFromProject(tenantId: string, projectId: string, agent: AgentActor): Promise<Project | undefined>;

    /** 채널 본문에 메시지를 남긴다. 그 테넌트에 없는 프로젝트의 채널이거나 조직 밖의 쓴 이면 `undefined` 다 */
    addChannelMessage(tenantId: string, message: Omit<ChannelMessage, "tenantId">): Promise<ChannelMessage | undefined>;
    getChannelMessage(tenantId: string, id: string): Promise<ChannelMessage | undefined>;
    /** 그 채널의 본문. 남긴 턴이다 */
    listChannelMessages(tenantId: string, channel: ChannelScope): Promise<ReadonlyArray<ChannelMessage>>;
    /**
     * 스레드가 끝났다고 적는다(10c-5). 이미 끝났으면 이번 기록으로 바꾼다. 그 테넌트에 없는 메시지이거나 조직 밖의 끝낸 이면 `undefined` 다.
     */
    closeThread(tenantId: string, closure: Omit<ThreadClosure, "tenantId">): Promise<ThreadClosure | undefined>;
    /** 끝난 스레드를 다시 연다(끝남을 삭제한다). 끝나 있지 않았으면 `false` 다 */
    reopenThread(tenantId: string, messageId: string): Promise<boolean>;
    /** 그 뿌리 메시지들 가운데 끝난 스레드의 기록 */
    listThreadClosures(tenantId: string, messageIds: ReadonlyArray<string>): Promise<ReadonlyArray<ThreadClosure>>;
}
