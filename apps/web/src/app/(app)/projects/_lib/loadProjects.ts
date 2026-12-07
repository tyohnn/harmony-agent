import { Schema } from "effect";

import { GET as projectsGet } from "@/app/api/projects/route";
import { paths } from "@/lib/paths";

import { readRoute } from "../../_lib/route";

/** 목록의 한 줄 */
export const ProjectRow = Schema.Struct({ id: Schema.String, name: Schema.String });

export type ProjectRow = typeof ProjectRow.Type;

/** 프로젝트 목록이 처음 그리는 값. 창구를 그대로 호출해 읽는다(`.claude/rules/data-fetching.md`). 읽지 못하면 비어 있다 */
export const loadProjectList = async (): Promise<ReadonlyArray<ProjectRow>> =>
{
    const sent = await readRoute(Schema.Array(ProjectRow), projectsGet, paths.projectsApi(), { params: {} });

    return sent.ok ? sent.value : [];
};
