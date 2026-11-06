"use client";

import { useEffect, useState } from "react";

import { SUMMARY_PATH, type SpaceScope } from "@os-playground/agents";
import { EmptyState } from "@os-playground/blocks/empty-state";

import { FileView } from "@/components/drive/FileView";
import { coordinatorRole } from "@/lib/channel";
import { readFile } from "@/lib/driveApi";

/**
 * 채널의 「요약」 탭. 팀장 · 코디네이터가 스레드가 끝날 때마다 고쳐 쓰는 채널 요약(`.channel/요약.md`)을 본다. 판이 쌓이고 내력이 남는 것은
 * 다른 파일과 같다.
 *
 * ⚠ 요약은 사람이 만들지 않는다. 없으면 빈 화면만 서고, 있으면 다른 파일처럼 고칠 수 있다.
 * ⚠ 채널의 목적은 이 탭이 아니라 팀 설정 · 프로젝트 설정에서 고친다(걷은 캔버스의 자리, 2026-11-06).
 * ⚠ `space` 는 부르는 쪽이 같은 공간이면 같은 객체를 넘긴다(`useMemo`). 새 객체를 넘기면 보던 판과 고치던 글이 처음으로 돌아간다.
 */
export function SummaryTab({ space }: { readonly space: SpaceScope })
{
    const [state, setState] = useState<"loading" | "missing" | "ready">("loading");

    useEffect(() =>
    {
        void readFile(space, SUMMARY_PATH).then((file) => setState(file === undefined ? "missing" : "ready"));
    }, [space]);

    switch (state)
    {
        case "loading":
            return null;
        case "ready":
            return <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5"><FileView space={space} path={SUMMARY_PATH} onSaved={() => undefined} /></div>;
        case "missing":
            return <EmptyState className="m-auto" title="아직 요약이 없어요" description={`스레드가 끝나면 ${space.kind === "team" ? "팀장이" : `${coordinatorRole("project")}가`} 적어요.`} />;
    }
}
