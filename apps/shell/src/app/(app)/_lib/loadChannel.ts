import { Schema } from "effect";

import { MEMORY_INDEX } from "@os-playground/agents";

import { GET as fileGet } from "@/app/api/drive/file/route";
import { GET as projectGet } from "@/app/api/projects/[id]/route";
import { GET as staffingGet } from "@/app/api/projects/[id]/staffing/route";
import { GET as teamGet } from "@/app/api/teams/[id]/route";
import { channelSnapshot, type ChannelKind, type RouteCaller } from "@/app/api/_lib/channelSnapshot";
import { ChannelFeed, ChannelPlan } from "@/lib/channelApi";
import { channelSpace } from "@/lib/channel";
import { DriveEntry, DriveFile } from "@/lib/driveApi";
import { listingOf, type DriveListing } from "@/lib/driveListing";
import { paths } from "@/lib/paths";
import { listedOpened, type OpenedFile } from "@/lib/driveOpen";
import { memoryShown } from "@/lib/memoryShown";
import { readSent, type Sent } from "@/lib/request";
import { Staffing, TeamDetail } from "@/lib/teamsApi";

import { loadOpenFile, type OpenFileView } from "./loadFile";
import { callRoute, readRoute } from "./route";

/**
 * 채널 화면(팀 · 프로젝트)이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 잎에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 본문과 파일은 「바뀌었다」 신호(`…/changes`)와 같은 길(`channelSnapshot`)로 읽고 그 지문을 함께 넘긴다. 화면은 이 지문으로 신호를 열어,
 *    그린 뒤에 바뀐 것만 알림으로 받는다.
 */
export interface ChannelView
{
    /** 404 면 없거나 볼 수 없는 채널이다 */
    readonly feed: Sent<ChannelFeed>;
    readonly files: ReadonlyArray<DriveEntry>;
    /** 「파일 및 링크」 탭이 그리는 같은 목록(읽지 못함 · 실패를 구분한다) */
    readonly listing: DriveListing;
    /** 「계획」 탭의 작업 목록. 읽지 못하면 비어 있고 고치지 못한다 */
    readonly plan: ChannelPlan;
    /** 「메모리」 탭의 핵심 메모리(`memory/MEMORY.md`)의 내용. 없으면 비어 있다 */
    readonly memoryIndex?: string;
    /** 주소가 가리키는 연 파일(`?file=`). 「파일 및 링크」 탭이 연다 */
    readonly opened?: OpenFileView;
    /** 「메모리」 탭에 서는 메모리 파일(주소가 가리키는 메모리 파일이나 핵심 메모리, `memoryShown`) */
    readonly memory?: OpenFileView;
    readonly digest: string;
}

const serverCall: RouteCaller = (handler, path, params) => callRoute(handler, path, { params });

const asResponse = (body: { readonly status: number; readonly text: string }): Response => new Response(body.text, { status: body.status });

export const loadChannel = async (kind: ChannelKind, id: string, openedFile?: OpenedFile): Promise<ChannelView> =>
{
    const space = channelSpace(kind, id);
    // ⚠ 공유받은 파일(`&from=`)은 목록과 맞춘 뒤에 연다(`listedOpened`). 이 공간의 파일은 목록을 기다리지 않고 함께 읽는다
    const [snapshot, index, own] = await Promise.all([
        channelSnapshot(serverCall, kind, id),
        readRoute(DriveFile, fileGet, paths.driveFileApi(space, MEMORY_INDEX), { params: {} }),
        openedFile?.from === undefined ? loadOpenFile(space, openedFile) : Promise.resolve(undefined),
    ]);
    const [feed, files, plan] = await Promise.all([
        readSent(ChannelFeed, asResponse(snapshot.feed)),
        readSent(Schema.Array(DriveEntry), asResponse(snapshot.files)),
        readSent(ChannelPlan, asResponse(snapshot.plan)),
    ]);
    const memoryIndex = index.ok ? index.value.content ?? undefined : undefined;
    const entries = files.ok ? files.value : [];
    const opened = openedFile?.from === undefined ? own : await loadOpenFile(space, listedOpened(openedFile, entries));
    const shownPath = memoryShown(entries, openedFile?.from === undefined ? openedFile?.path : undefined);
    // ⚠ 메모리 탭의 파일이 주소의 연 파일과 같으면 다시 읽지 않는다
    const memory = shownPath === undefined ? undefined : shownPath === opened?.path && opened.from === undefined ? opened : await loadOpenFile(space, { path: shownPath });

    return {
        feed,
        files: entries,
        listing: listingOf(files),
        plan: plan.ok ? plan.value : { items: [], editable: false },
        ...(memoryIndex === undefined ? {} : { memoryIndex }),
        ...(opened === undefined ? {} : { opened }),
        ...(memory === undefined ? {} : { memory }),
        digest: snapshot.digest,
    };
};

export const loadTeam = (id: string): Promise<Sent<TeamDetail>> => readRoute(TeamDetail, teamGet, paths.teamApi(id), { params: { id } });

/** 프로젝트 채널의 헤더(고정 · 연 때). 프로젝트 창구의 답에서 이 둘만 읽는다 */
const ProjectHeader = Schema.Struct({ project: Schema.Struct({ pinned: Schema.optionalKey(Schema.Boolean), createdAt: Schema.String }) });

export interface ProjectHeader
{
    readonly pinned: boolean;
    readonly createdAt: string;
}

export const loadProject = async (id: string): Promise<{ readonly header: ProjectHeader | undefined; readonly staffing: Staffing | undefined }> =>
{
    const [header, staffing] = await Promise.all([
        readRoute(ProjectHeader, projectGet, paths.projectApi(id), { params: { id } }),
        readRoute(Staffing, staffingGet, paths.projectStaffingApi(id), { params: { id } }),
    ]);

    return {
        header: header.ok ? { pinned: header.value.project.pinned === true, createdAt: header.value.project.createdAt } : undefined,
        staffing: staffing.ok ? staffing.value : undefined,
    };
};
