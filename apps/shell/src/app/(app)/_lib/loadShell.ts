import { Option, Schema } from "effect";

import { GET as instancesGet } from "@/app/api/instances/route";
import { GET as meGet } from "@/app/api/me/route";
import { GET as projectsGet } from "@/app/api/projects/route";
import { GET as sessionsGet } from "@/app/api/sessions/route";
import { GET as teamsGet } from "@/app/api/teams/route";
import { Me } from "@/lib/meApi";
import { navListsOf, type NavLists } from "@/lib/navLists";
import { paths } from "@/lib/paths";

import { preload } from "./preload";

/**
 * 셸이 첫 화면에 그리는 값. 조직 고르기 · 브랜드 · 계정 자리가 들어온 사람을, 사이드바가 목록 넷을 읽는다.
 *
 * ⚠ 둘을 따로 읽는다. 들어온 사람은 쿠키만 보면 되어 빨리 오고, 목록은 장부를 넷 읽는다. 한 약속으로 묶으면 조직 이름이 목록을 기다린다.
 */
export const loadMe = async (): Promise<Me | undefined> => Option.getOrUndefined(Schema.decodeUnknownOption(Me)(await preload(meGet, paths.meApi())));

export const loadNavLists = async (): Promise<NavLists> =>
{
    const [sessions, projects, teams, deployments] = await Promise.all([
        preload(sessionsGet, paths.sessionsApi()),
        preload(projectsGet, paths.projectsApi()),
        preload(teamsGet, paths.teamsApi()),
        preload(instancesGet, paths.instancesApi()),
    ]);

    return navListsOf({ sessions, projects, teams, deployments });
};
