"use client";

import { useState, useTransition } from "react";

import type { ShareAccess, SpaceScope } from "@os-playground/agents";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Share } from "@os-playground/ui/icons";

import { shareFileAction, unshareFileAction } from "@/app/(app)/_lib/driveActions";
import type { ShareView } from "@/lib/driveApi";
import { parseSpace } from "@/lib/drive";
import type { Sent } from "@/lib/request";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 파일 하나의 「공유」 단추와 대화 상자. 지금 공유한 공간과 권한, 공유를 거두는 단추, 공간과 권한을 선택해 공유하는 칸이 선다.
 *
 * ⚠ 단추는 그 파일이 있는 공간에 쓸 수 있는 사람에게만 선다(공유 화면의 `canShare`). 공유받은 공간에서 연 파일에는 호출하는 쪽이 이 단추를 두지 않는다.
 *    공유받은 공간은 다시 공유하지 못하기 때문이다.
 * ⚠ 공유 화면(`view`)은 연 파일을 읽을 때 서버가 함께 읽어 넘긴다(`(app)/_lib/loadFile.ts`, 2026-11-12). 마운트에 읽지 않고, 공유하기 · 공유 끊기는 Server Action 이라
 *    끝나면 서버가 새 공유 화면을 다시 그린다.
 * ⚠ 이미 공유한 공간을 다시 선택하면 줄이 더해지지 않고 권한만 바뀐다.
 * ⚠ 자기가 볼 수 없게 된 대상 공간의 공유도 「볼 수 없는 공간」으로 서고 거둘 수 있다(2026-11-06). 그 공간의 이름은 창구가 싣지 않는다.
 */
const ACCESS_LABEL: Readonly<Record<ShareAccess, string>> = { view: "보기", edit: "고치기" };

const HIDDEN_SPACE = "볼 수 없는 공간";

export function ShareDialog({ space, path, view }: { readonly space: SpaceScope; readonly path: string; readonly view: ShareView | undefined })
{
    const [open, setOpen] = useState(false);
    const [target, setTarget] = useState("");
    const [access, setAccess] = useState<ShareAccess>("view");
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    if (view === undefined || !view.canShare)
    {
        return null;
    }

    // ⚠ 선택한 공간이 서버가 다시 그린 목록에 없으면(공간이 사라졌으면) 첫 공간으로 돌아온다
    const chosen = view.targets.some((each) => each.space === target) ? target : (view.targets[0]?.space ?? "");

    const act = (work: () => Promise<Sent<unknown>>): void =>
    {
        startTransition(async () =>
        {
            const sent = await work();

            setError(sent.ok ? null : sent.error);
        });
    };

    const submit = (): void =>
    {
        const scope = parseSpace(chosen);

        if (scope !== undefined)
        {
            act(() => shareFileAction(space, path, scope, access));
        }
    };

    return (
        <>
            <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                {
                    setError(null);
                    setOpen(true);
                }}
            >
                <Share data-icon="inline-start" aria-hidden />공유
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogHeader><DialogTitle>{path.split("/").at(-1) ?? path} 공유</DialogTitle></DialogHeader>
                    <ul aria-label="공유한 공간" className="flex flex-col gap-1">
                        {view.shares.length === 0
                            ? <li className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 공유한 공간이 없어요.</li>
                            : view.shares.map((share) => (
                                <li key={share.id} className="flex items-center gap-2">
                                    <span className={share.name === null ? "min-w-0 flex-1 truncate text-muted-foreground" : "min-w-0 flex-1 truncate"}>{share.name ?? HIDDEN_SPACE}</span>
                                    <Badge variant="outline">{ACCESS_LABEL[share.access]}</Badge>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        aria-label={`${share.name ?? HIDDEN_SPACE} 공유 끊기`}
                                        disabled={pending}
                                        onClick={() => act(() => unshareFileAction(space, path, share.id))}
                                    >
                                        공유 끊기
                                    </Button>
                                </li>
                            ))}
                    </ul>
                    <form
                        className="flex flex-wrap items-center gap-2"
                        onSubmit={(event) =>
                        {
                            event.preventDefault();
                            submit();
                        }}
                    >
                        <NativeSelect aria-label="공유할 공간" value={chosen} disabled={view.targets.length === 0} onChange={(event) => setTarget(event.target.value)}>
                            {view.targets.map((each) => <NativeSelectOption key={each.space} value={each.space}>{each.name}</NativeSelectOption>)}
                        </NativeSelect>
                        <NativeSelect aria-label="권한" value={access} onChange={(event) => setAccess(event.target.value === "edit" ? "edit" : "view")}>
                            <NativeSelectOption value="view">{ACCESS_LABEL.view}</NativeSelectOption>
                            <NativeSelectOption value="edit">{ACCESS_LABEL.edit}</NativeSelectOption>
                        </NativeSelect>
                        <Button type="submit" size="sm" disabled={chosen === "" || pending}>공유하기</Button>
                    </form>
                    {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                </DialogContent>
            </Dialog>
        </>
    );
}
