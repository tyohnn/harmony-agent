import { Schema } from "effect";

import { GET as instancesGet } from "@/app/api/instances/route";
import { InstanceChoice } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";

import { readRoute } from "./route";

/**
 * 프로젝트 화면이 함께 읽는 조직의 고용한 에이전트. 설정 · 연결은 프로젝트 화면의 「설정」 · 「앱」 탭이 읽는다(`projects/_lib/loadProjectTab.ts`, 2026-11-18).
 * 팀 정보 창(`?details=`)은 팀과 함께 걷었다(2026-11-20).
 *
 * ⚠ 읽지 못하면 비어 있다.
 */
export const deployments = async (): Promise<ReadonlyArray<InstanceChoice>> =>
{
    const read = await readRoute(Schema.Array(InstanceChoice), instancesGet, paths.instancesApi(), { params: {} });

    return read.ok ? read.value : [];
};
