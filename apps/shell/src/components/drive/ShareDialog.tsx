"use client";

import { useCallback, useEffect, useState } from "react";

import type { ShareAccess, SpaceScope } from "@os-playground/agents";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Share } from "@os-playground/ui/icons";

import { fileShares, shareFile, unshareFile, type ShareView } from "@/lib/driveApi";
import { parseSpace } from "@/lib/drive";

/**
 * 파일 하나의 「공유」 단추와 대화 상자. 지금 공유한 공간과 권한, 공유를 거두는 단추, 공간과 권한을 골라 공유하는 칸이 선다.
 *
 * ⚠ 단추는 그 파일이 있는 공간에 쓸 수 있는 사람에게만 선다(공유 화면의 `canShare`). 공유받은 공간에서 연 파일에는 부르는 쪽이 이 단추를 두지 않는다.
 *    공유받은 공간은 다시 공유하지 못하기 때문이다.
 * ⚠ 이미 공유한 공간을 다시 고르면 줄이 더해지지 않고 권한만 바뀐다.
 */
const ACCESS_LABEL: Readonly<Record<ShareAccess, string>> = { view: "보기", edit: "고치기" };

export function ShareDialog({ space, path }: { readonly space: SpaceScope; readonly path: string })
{
    const [view, setView] = useState<ShareView | undefined>(undefined);
    const [open, setOpen] = useState(false);
    const [target, setTarget] = useState("");
    const [access, setAccess] = useState<ShareAccess>("view");
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async (): Promise<void> =>
    {
        const found = await fileShares(space, path);

        setView(found);
        setTarget((current) => (current === "" || found?.targets.every((each) => each.space !== current) === true ? (found?.targets[0]?.space ?? "") : current));
    }, [space, path]);

    useEffect(() =>
    {
        void load();
    }, [load]);

    if (view === undefined || !view.canShare)
    {
        return null;
    }

    const act = async (work: Promise<string | null>): Promise<void> =>
    {
        setError(await work);
        await load();
    };

    const submit = (): void =>
    {
        const scope = parseSpace(target);

        if (scope !== undefined)
        {
            void act(shareFile(space, path, scope, access));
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
                                <li key={share.space} className="flex items-center gap-2">
                                    <span className="min-w-0 flex-1 truncate">{share.name}</span>
                                    <Badge variant="outline">{ACCESS_LABEL[share.access]}</Badge>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        aria-label={`${share.name} 공유 거두기`}
                                        onClick={() =>
                                        {
                                            const scope = parseSpace(share.space);

                                            if (scope !== undefined)
                                            {
                                                void act(unshareFile(space, path, scope));
                                            }
                                        }}
                                    >
                                        거두기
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
                        <NativeSelect aria-label="공유할 공간" value={target} disabled={view.targets.length === 0} onChange={(event) => setTarget(event.target.value)}>
                            {view.targets.map((each) => <NativeSelectOption key={each.space} value={each.space}>{each.name}</NativeSelectOption>)}
                        </NativeSelect>
                        <NativeSelect aria-label="권한" value={access} onChange={(event) => setAccess(event.target.value === "edit" ? "edit" : "view")}>
                            <NativeSelectOption value="view">{ACCESS_LABEL.view}</NativeSelectOption>
                            <NativeSelectOption value="edit">{ACCESS_LABEL.edit}</NativeSelectOption>
                        </NativeSelect>
                        <Button type="submit" size="sm" disabled={target === ""}>공유하기</Button>
                    </form>
                    {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
                </DialogContent>
            </Dialog>
        </>
    );
}
