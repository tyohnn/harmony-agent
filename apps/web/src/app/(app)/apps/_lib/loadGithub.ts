import { GET as githubGet } from "@/app/api/github/route";
import { GET as repositoriesGet } from "@/app/api/github/repositories/route";
import { GithubStatus, RepositoryList } from "@/lib/github";
import { paths } from "@/lib/paths";

import { readRoute } from "../../_lib/route";

/**
 * 앱 › 깃허브 개요의 「깃허브 앱」 카드가 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 설치 상태와 저장소 목록은 함께 읽는다. 목록 창구가 설치가 없으면 `not_installed` 로 답하므로 상태를 기다려 호출할 이유가 없다(옛 화면은 둘이 폭포였다).
 * ⚠ 설치가 없으면 화면은 목록을 쓰지 않는다. 읽지 못하면 `undefined` 이고 상태는 한 줄로, 목록은 저장소 자리의 한 줄로 알린다.
 */
export interface GithubView
{
    readonly status: GithubStatus | undefined;
    readonly list: RepositoryList | undefined;
}

export const loadGithub = async (): Promise<GithubView> =>
{
    const [status, list] = await Promise.all([
        readRoute(GithubStatus, githubGet, paths.githubApi(), { params: {} }),
        readRoute(RepositoryList, repositoriesGet, paths.githubRepositoriesApi(), { params: {} }),
    ]);

    return { status: status.ok ? status.value : undefined, list: list.ok ? list.value : undefined };
};
