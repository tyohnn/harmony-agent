"use client";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";

import { PurposeField } from "@/components/channel/PurposeField";

/**
 * 프로젝트 설정. 프로젝트에는 설정 화면이 없어 채널의 ⋮ 메뉴가 이 창을 연다. 채널의 목적을 고친다(걷은 캔버스의 자리, 2026-11-06).
 * 이 채널의 커넥터 · 스킬 켜기는 ⋮ 메뉴의 「연결」 창에 있다(`ChannelConnectionsDialog`, 2026-11-11).
 *
 * ⚠ 창을 열 때마다 목적을 다시 읽는다. 닫힌 창은 그리지 않아 `PurposeField` 가 새로 선다.
 */
export function ProjectSettingsDialog({ projectId, open, onOpenChange }: { readonly projectId: string; readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader><DialogTitle>프로젝트 설정</DialogTitle></DialogHeader>
                {open ? <PurposeField kind="project" id={projectId} /> : null}
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
