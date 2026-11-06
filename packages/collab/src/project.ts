import { Actor } from "@os-playground/org";
import { ChannelVisibility, type ProjectStaffing } from "./team";

export interface ProjectMessage
{
    readonly text: string;
    readonly threadId: string;
    readonly at: string;
}

/**
 * 프로젝트. 스레드 여럿과 코디네이터에게 한 말에, 10단계부터 참여한 팀 · 연 팀 · 진행 담당 · 따로 초대한 이가 붙는다.
 *
 * ⚠ 9단계까지 만든 프로젝트는 참여한 팀과 초대한 이가 비어 있고 연 팀과 진행 담당이 없다. 그대로 읽히고 그대로 돈다.
 * ⚠ 장부는 공개 여부(`visibility`, 12b)를 늘 채워 돌려준다. 12b 전의 프로젝트는 공개다.
 * ⚠ 목적(`purpose`)은 칸이 없으면 아직 적은 적이 없는 것이고, 빈 글은 비운 것이다. 장부는 받은 글을 그대로 둔다.
 */
export interface Project extends ProjectStaffing
{
    readonly id: string;
    readonly tenantId: string;
    readonly name: string;
    /** 프로젝트 채널의 목적(200자). 없으면 아직 적은 적이 없다 */
    readonly purpose?: string;
    readonly createdAt: string;
    readonly pinned: boolean;
    readonly messages: ReadonlyArray<ProjectMessage>;
}

export interface NewProject
{
    readonly id: string;
    readonly name: string;
    readonly createdAt: string;
    readonly pinned: boolean;
    /** 참여한 팀. 차례대로 선다. 비우면 팀 없는 프로젝트다 */
    readonly teamIds?: ReadonlyArray<string>;
    /** 연 팀. 참여한 팀 가운데 하나여야 한다 */
    readonly originTeamId?: string;
    readonly coordinator?: Actor;
    /** 프로젝트 채널의 공개 여부. 주지 않으면 공개다 */
    readonly visibility?: ChannelVisibility;
    /** 프로젝트 채널의 목적. 주지 않으면 칸이 없다 */
    readonly purpose?: string;
}
