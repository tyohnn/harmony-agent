"use client";

import { useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";

import type { SessionFile } from "@/lib/appsApi";

import { WIDGET_LABELS } from "./labels";

/**
 * 화면이 연 파일 선택(`window.openai.selectFiles`). 이 세션의 파일(사람이 붙인 것과 화면이 업로드한 것)에서 선택한다.
 *
 * ⚠ ChatGPT 는 파일 보관함에서 선택하게 한다. 이 창의 보관함은 세션의 첨부라서 그 목록을 보인다. 닫으면 빈 목록을 돌려준다.
 */
export function FilePicker({ files, onDone }: { readonly files: ReadonlyArray<SessionFile>; readonly onDone: (files: ReadonlyArray<SessionFile>) => void })
{
    const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());

    const toggle = (fileId: string, on: boolean): void => setChosen((current) => (on ? new Set([...current, fileId]) : new Set([...current].filter((id) => id !== fileId))));

    return (
        <Dialog open onOpenChange={(open) => (open ? undefined : onDone([]))}>
            <DialogContent data-slot="widget-file-picker">
                <DialogHeader><DialogTitle>{WIDGET_LABELS.pick.title}</DialogTitle></DialogHeader>
                {files.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{WIDGET_LABELS.pick.empty}</p>
                    : (
                        <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
                            {files.map((file) => (
                                <li key={file.fileId}>
                                    <label className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[length:var(--ui-text-sm)] hover:bg-muted/60">
                                        <Checkbox checked={chosen.has(file.fileId)} onCheckedChange={(on) => toggle(file.fileId, on)} />
                                        <span className="truncate">{file.fileName}</span>
                                    </label>
                                </li>
                            ))}
                        </ul>
                    )}
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={() => onDone([])}>{WIDGET_LABELS.pick.cancel}</Button>
                    <Button type="button" disabled={chosen.size === 0} onClick={() => onDone(files.filter((file) => chosen.has(file.fileId)))}>{WIDGET_LABELS.pick.choose}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
