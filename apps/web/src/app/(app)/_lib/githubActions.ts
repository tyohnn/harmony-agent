"use server";

import { refresh } from "next/cache";

import { DELETE as githubDelete } from "@/app/api/github/route";
import { DeleteResult } from "@/lib/github";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 「깃허브」 화면의 바꾸기(Server Action, 2026-11-12). 「연결 삭제」가 `useTransition` 안에서 호출한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`). 조직 소유자만 삭제하는 판정은 창구의 것이다.
 * ⚠ 실패해도 `refresh()` 한다. 그사이 다른 창에서 바뀌었을 수 있다.
 * ⚠ 「설치하기」는 깃허브의 설치 화면으로 문서를 옮기는 창구 링크(`/api/github/install`)라 액션이 아니다.
 */
export async function removeGithubAction(): Promise<Sent<typeof DeleteResult.Type>>
{
    const sent = await readRoute(DeleteResult, githubDelete, paths.githubApi(), { method: "DELETE", params: {} });

    refresh();

    return sent;
}
