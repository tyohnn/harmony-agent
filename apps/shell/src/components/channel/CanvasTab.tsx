"use client";

import { useEffect, useState } from "react";

import { CANVAS_PATH, SUMMARY_PATH, type SpaceScope } from "@os-playground/agents";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";

import { FileEditor } from "@/components/drive/FileEditor";
import { FileView } from "@/components/drive/FileView";
import { coordinatorRole } from "@/lib/channel";
import { readFile, writeFile } from "@/lib/driveApi";

/**
 * 채널의 캔버스. 그 채널의 드라이브 공간에 있는 문서 하나(`캔버스.md`)다. 판이 쌓이고 내력이 남는 것은 다른 파일과 같다.
 * 위의 「요약」으로 바꾸면 팀장 · 진행 담당이 스레드가 끝날 때마다 고쳐 쓰는 채널 요약(`.channel/요약.md`)을 본다.
 *
 * ⚠ 캔버스는 처음 만들 때 선다. 만들기 전에는 빈 화면과 「캔버스 만들기」만 선다.
 * ⚠ 요약은 사람이 만들지 않는다. 없으면 빈 화면만 서고, 있으면 다른 파일처럼 고칠 수 있다.
 * ⚠ `space` 는 부르는 쪽이 같은 공간이면 같은 객체를 넘긴다(`useMemo`). 새 객체를 넘기면 보던 판과 고치던 글이 처음으로 돌아간다.
 */
type State = "loading" | "missing" | "writing" | "ready";

type View = "canvas" | "summary";

function Canvas({ space }: { readonly space: SpaceScope })
{
    const [state, setState] = useState<State>("loading");
    const [error, setError] = useState<string | null>(null);

    useEffect(() =>
    {
        void readFile(space, CANVAS_PATH).then((file) => setState(file === undefined ? "missing" : "ready"));
    }, [space]);

    switch (state)
    {
        case "loading":
            return null;
        case "ready":
            return <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5"><FileView space={space} path={CANVAS_PATH} onSaved={() => undefined} /></div>;
        case "missing":
            return <EmptyState className="m-auto" title="아직 캔버스가 없어요" description="채널 사람들이 함께 고치는 문서 하나를 만들어 보세요." action={<Button onClick={() => setState("writing")}>캔버스 만들기</Button>} />;
        case "writing":
            return (
                <div className="flex min-h-0 flex-1 flex-col gap-3 p-5">
                    {error === null ? null : <p role="alert" className="text-destructive">{error}</p>}
                    <FileEditor
                        path={CANVAS_PATH}
                        content=""
                        submit="캔버스 만들기"
                        onClose={() => setState("missing")}
                        onSave={async (_path, content) =>
                        {
                            const saved = await writeFile(space, { path: CANVAS_PATH, content, baseVersion: 0 });

                            if (saved.kind === "failed")
                            {
                                setError(saved.error);

                                return;
                            }

                            setState("ready");
                        }}
                    />
                </div>
            );
    }
}

function Summary({ space }: { readonly space: SpaceScope })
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
            return <EmptyState className="m-auto" title="아직 요약이 없어요" description={`스레드가 끝나면 ${coordinatorRole(space.kind === "team" ? "team" : "project")}이 적어요.`} />;
    }
}

export function CanvasTab({ space }: { readonly space: SpaceScope })
{
    const [view, setView] = useState<View>("canvas");

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div role="group" aria-label="캔버스와 요약" className="flex shrink-0 gap-1 px-5 pt-3">
                <Button variant={view === "canvas" ? "secondary" : "ghost"} size="sm" aria-pressed={view === "canvas"} onClick={() => setView("canvas")}>캔버스</Button>
                <Button variant={view === "summary" ? "secondary" : "ghost"} size="sm" aria-pressed={view === "summary"} onClick={() => setView("summary")}>요약</Button>
            </div>
            {view === "canvas" ? <Canvas space={space} /> : <Summary space={space} />}
        </div>
    );
}
