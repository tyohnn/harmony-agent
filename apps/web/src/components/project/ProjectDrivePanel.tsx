"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { cn } from "@os-playground/ui/lib/utils";

import type { ChannelView } from "@/app/(app)/_lib/loadChannel";
import { MemoryTab } from "@/components/channel/MemoryTab";
import { DriveBrowser } from "@/components/drive/DriveBrowser";
import { channelSpace } from "@/lib/channel";
import { paths } from "@/lib/paths";
import { driveViewFor, type DriveView } from "@/lib/projectTabs";

/**
 * 프로젝트 화면 오른쪽 「컨텍스트」 탭의 드라이브(2026-11-18, 「드라이브」 탭이던 것을 2026-12-09 에 컨텍스트로 묶었다). 프로젝트 공간의 파일과 메모리(`memory/`)를 사이드 패널 안에서 본다.
 * 파일 칸은 드라이브 화면과 같은 `DriveBrowser` 이고, 메모리는 채널의 「메모리」 탭과 같은 `MemoryTab` 이다. 걷은 「채널로 보기」의 「파일 및 링크」 · 「메모리」 탭 자리다.
 *
 * ⚠ 목록 · 핵심 메모리 · 연 파일은 페이지가 채널 본문과 함께 읽어 넘긴다(`loadChannel`). 파일을 누르면 주소의 `?file=` 만 바뀌고 서버가 그 파일을 읽어 이 칸에 연다.
 * ⚠ 「파일 · 메모리」는 다시 읽을 것이 없어 주소에 두지 않는다. 주소가 메모리 파일을 가리키면 「메모리」로 연다.
 * ⚠ 「드라이브에서 보기」는 「파일 · 메모리」 줄의 오른쪽 끝에 선다(2026-12-09). 패널 머리는 탭 줄이라 탭마다의 도구를 두지 않는다.
 */
export function ProjectDrivePanel({ projectId, view }: { readonly projectId: string; readonly view: ChannelView })
{
    const space = useMemo(() => channelSpace("project", projectId), [projectId]);
    const [shown, setShown] = useState<DriveView>(driveViewFor(view.opened));

    return (
        <Tabs value={shown} onValueChange={(next) => setShown(next === "memory" ? "memory" : "files")} className="flex h-full min-h-0 flex-col gap-0">
            <div className="flex shrink-0 items-center border-b border-border pr-2 pl-4">
                <TabsList variant="line" className="h-9">
                    <TabsTrigger value="files" className="px-2">파일</TabsTrigger>
                    <TabsTrigger value="memory" className="px-2">메모리</TabsTrigger>
                </TabsList>
                <ProjectDriveLink projectId={projectId} className="ml-auto" />
            </div>
            <TabsContent value="files" className="flex min-h-0 flex-1 flex-col">
                <DriveBrowser space={space} listing={view.listing} {...(view.opened === undefined ? {} : { opened: view.opened })} className="min-h-0 flex-1" />
            </TabsContent>
            <TabsContent value="memory" className="flex min-h-0 flex-1 flex-col">
                <MemoryTab space={space} entries={view.files} {...(view.memoryIndex === undefined ? {} : { index: view.memoryIndex })} {...(view.memory === undefined ? {} : { shown: view.memory })} />
            </TabsContent>
        </Tabs>
    );
}

/** 같은 공간을 드라이브 화면에서 크게 연다 */
function ProjectDriveLink({ projectId, className }: { readonly projectId: string; readonly className?: string })
{
    return (
        <Link href={paths.driveSpace({ kind: "project", projectId })} className={cn("rounded-md px-2 py-1 text-[length:var(--ui-text-sm)] text-muted-foreground hover:bg-muted hover:text-foreground", className)}>
            드라이브에서 보기
        </Link>
    );
}
