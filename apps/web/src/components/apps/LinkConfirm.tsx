"use client";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";

import { WIDGET_LABELS } from "./labels";

/**
 * 화면이 연 바깥 링크를 열지 묻는 대화 상자(`window.openai.openExternal` · `ui/open-link`). 앱이 적은 되돌아올 곳(`redirect_domains`)에 든
 * 곳은 묻지 않고 바로 연다. 그 밖의 곳만 여기서 묻는다.
 *
 * ⚠ 주소는 통째로 보인다. 사람이 어디로 가는지 보고 선택하게 한다. 닫으면 열지 않는다.
 */
export function LinkConfirm({ appName, url, onDone }: { readonly appName: string; readonly url: string; readonly onDone: (open: boolean) => void })
{
    return (
        <Dialog open onOpenChange={(open) => (open ? undefined : onDone(false))}>
            <DialogContent data-slot="widget-link-confirm">
                <DialogHeader>
                    <DialogTitle>{WIDGET_LABELS.link.title}</DialogTitle>
                    <DialogDescription>{WIDGET_LABELS.link.body(appName)}</DialogDescription>
                </DialogHeader>
                <p className="break-all rounded-md bg-muted/60 px-3 py-2 font-mono text-[length:var(--ui-text-xs)]">{url}</p>
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={() => onDone(false)}>{WIDGET_LABELS.link.close}</Button>
                    <Button type="button" onClick={() => onDone(true)}>{WIDGET_LABELS.link.open}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
