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
 * ⚠ 에이전트 공간은 그 에이전트를 고용한 사람만 읽고 쓴다(2026-11-20). 남의 에이전트 공간은 조직 소유자에게도 없는 공간이라 목록을 읽지 못한다.
 *    하모니에게는 에이전트 공간이 없어(2026-11-19) 그 주소는 없는 공간과 같다.
 *    들어온 사람을 읽지 못하거나 하모니의 주소면 공간을 세우지 않는다(`space` 가 없다). 다이렉트 메시지 공간의 화면은 DM 과 함께 걷었다(2026-11-17).
 * ⚠ 이름은 팀 · 프로젝트 · 고용한 에이전트 목록에서 선택한다. 찾지 못하면 「드라이브」다.
 */
export type DriveKind = "org" | "team" | "project" | "agent";

export interface DriveView
{
    readonly name: string;
    /** 들어온 사람을 읽지 못해 세우지 못했으면 없다 */
    readonly space?: SpaceScope;
    readonly listing: DriveListing;
}

const Named = Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, harmony: Schema.optionalKey(Schema.Boolean) }));

type Name = { readonly name: string; readonly harmony: boolean };

const nameOf = async (kind: Exclude<DriveKind, "org">, id: string): Promise<Name> =>
{
    const rows = kind === "team"
        ? await readRoute(Named, teamsGet, paths.teamsApi(), { params: {} })
        : kind === "project"
            ? await readRoute(Named, projectsGet, paths.projectsApi(), { params: {} })
            : await readRoute(Named, instancesGet, paths.instancesApi(), { params: {} });
    const row = rows.ok ? rows.value.find((each) => each.id === id) : undefined;

    return { name: row?.name ?? "드라이브", harmony: row?.harmony === true };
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
            const [{ name }, listing] = await Promise.all([nameOf(kind, id), listingFor(space)]);

            return { name, space, listing };
        }
        case "agent":
        {
            const [{ name, harmony }, me] = await Promise.all([nameOf(kind, id), loadMe()]);

            if (harmony)
            {
                return { name: "드라이브", listing: UNREADABLE };
            }

            if (me === undefined)
            {
                return { name, listing: UNREADABLE };
            }

            const space: SpaceScope = { kind, instanceId: id };
            const listing = await listingFor(space);

            // ⚠ 남이 고용한 에이전트의 공간은 없는 공간과 같다(2026-11-20). 공간을 세우지 않아 화면이 「찾지 못했어요」를 보인다
            return listing.kind === "unreadable" ? { name: "드라이브", listing } : { name, space, listing };
        }
    }
};
