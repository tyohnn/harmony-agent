import { Schema } from "effect";

import type { SpaceScope } from "@os-playground/agents";

import { GET as driveGet } from "@/app/api/drive/route";
import { GET as instancesGet } from "@/app/api/instances/route";
import { GET as projectsGet } from "@/app/api/projects/route";
import { GET as teamsGet } from "@/app/api/teams/route";
import { DriveEntry } from "@/lib/driveApi";
import { listingOf, type DriveListing } from "@/lib/driveListing";
import { paths } from "@/lib/paths";

import { loadMe } from "../../_lib/loadShell";
import { readRoute } from "../../_lib/route";

/**
 * 드라이브 화면이 처음 그리는 값: 공간의 이름 · 그 공간 · 쓸 수 있는지 · 파일 목록. 서버 컴포넌트가 창구를 그대로 호출해 읽는다
 * (`.claude/rules/data-fetching.md`).
 *
 * ⚠ 에이전트 공간은 조직의 사람 누구나 읽고 쓰는 것은 조직 소유자뿐이다. 다이렉트 메시지 공간은 들어온 사람과 그 배포의 공간이라 주소에
 *    사람 번호가 없다. 둘 다 들어온 사람을 읽지 못하면 공간을 세우지 않는다(`space` 가 없다).
 * ⚠ 이름은 팀 · 프로젝트 · 배포 목록에서 선택한다. 찾지 못하면 「드라이브」다.
 */
export type DriveKind = "org" | "team" | "project" | "agent" | "dm";

export interface DriveView
{
    readonly name: string;
    /** 들어온 사람을 읽지 못해 세우지 못했으면 없다 */
    readonly space?: SpaceScope;
    /** 쓰지 못하는 이유(소유자가 아닌 사람의 에이전트 공간) */
    readonly readOnly?: string;
    readonly listing: DriveListing;
}

const Named = Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String }));

const nameOf = async (kind: Exclude<DriveKind, "org">, id: string): Promise<string> =>
{
    const rows = kind === "team"
        ? await readRoute(Named, teamsGet, paths.teamsApi(), { params: {} })
        : kind === "project"
            ? await readRoute(Named, projectsGet, paths.projectsApi(), { params: {} })
            : await readRoute(Named, instancesGet, paths.instancesApi(), { params: {} });
    const name = rows.ok ? rows.value.find((row) => row.id === id)?.name : undefined;

    return name === undefined ? "드라이브" : kind === "dm" ? `${name} · 다이렉트 메시지` : name;
};

const UNREADABLE: DriveListing = { kind: "unreadable" };

const listingFor = async (space: SpaceScope): Promise<DriveListing> =>
    listingOf(await readRoute(Schema.Array(DriveEntry), driveGet, paths.driveApi(space), { params: {} }));

export const loadDrive = async (kind: DriveKind, id: string): Promise<DriveView> =>
{
    switch (kind)
    {
        case "org":
        {
            const space: SpaceScope = { kind };

            return { name: "공용", space, listing: await listingFor(space) };
        }
        case "team":
        case "project":
        {
            const space: SpaceScope = kind === "team" ? { kind, teamId: id } : { kind, projectId: id };
            const [name, listing] = await Promise.all([nameOf(kind, id), listingFor(space)]);

            return { name, space, listing };
        }
        case "agent":
        case "dm":
        {
            const [name, me] = await Promise.all([nameOf(kind, id), loadMe()]);

            if (me === undefined)
            {
                return { name, listing: UNREADABLE };
            }

            const space: SpaceScope = kind === "agent" ? { kind, instanceId: id } : { kind, instanceId: id, userId: me.user.id };
            const readOnly = kind === "agent" && me.current.role !== "owner" ? { readOnly: "조직 소유자만 파일을 업로드하고 만들 수 있어요." } : {};

            return { name, space, ...readOnly, listing: await listingFor(space) };
        }
    }
};
