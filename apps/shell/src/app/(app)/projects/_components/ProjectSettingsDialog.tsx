"use client";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";

import { PurposeField } from "@/components/channel/PurposeField";
import { RulesField } from "@/components/channel/RulesField";
import { PendingLines } from "@/components/screen/Pending";

import type { ProjectDialogs } from "../../_lib/loadChannelDialogs";

import { TriggersField } from "./TriggersField";

/**
 * 프로젝트 설정. 프로젝트에는 설정 화면이 없어 채널의 ⋮ 메뉴가 이 창을 연다. 채널의 목적(걷은 캔버스의 자리, 2026-11-06)과 규칙 · 트리거(2026-11-18)를 고친다.
 * 이 채널의 커넥터 · 스킬 켜기는 ⋮ 메뉴의 「연결」 창에 있다(`ChannelConnectionsDialog`, 2026-11-11).
 *
 * ⚠ 창은 주소(`?settings=1`)에 있고, 목적 · 규칙은 서버가 창을 열 때 읽어 넘긴다(`values`). 읽는 동안은 기다리는 얼굴이다.
 * ⚠ 칸은 저장된 목적 · 규칙을 키로 다시 선다. 다시 열 때 지난 값이 먼저 서도, 서버가 새로 읽은 값이 오면 칸이 그 값으로 바뀐다.
 */
export function ProjectSettingsDialog({ projectId, values, open, onOpenChange }: {
    readonly projectId: string;
    readonly values: ProjectDialogs["settings"];
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
})
{
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader><DialogTitle>프로젝트 설정</DialogTitle></DialogHeader>
                {values === undefined
                    ? <PendingLines />
                    : (
                        <div className="flex flex-col gap-5">
                            <PurposeField key={values.purpose?.purpose ?? ""} kind="project" id={projectId} purpose={values.purpose} />
                            <RulesField key={(values.rules?.rules ?? []).join("\n")} projectId={projectId} rules={values.rules} />
                            <TriggersField triggers={values.triggers} />
                        </div>
                    )}
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
