"use client";

import { useEffect, useState, useTransition } from "react";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@os-playground/ui/components/alert-dialog";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { toast } from "@os-playground/ui/components/toast";

import { blankEnvironmentDraft, type EnvironmentIssue } from "@os-playground/agents";

import { ErrorText } from "@/components/screen/ErrorText";
import { draftOf, formOf, type EnvironmentForm } from "@/lib/environments";
import { archiveEnvironmentAction, saveEnvironmentAction } from "@/app/(app)/_lib/environmentActions";
import { environmentDetail, type EnvironmentRow } from "@/lib/environmentsApi";
import { hasMetadataIssues, metadataRowIssues } from "@/lib/environmentsMetadata";

import { EnvironmentSections } from "./EnvironmentSections";
import { useInstalledApps } from "./useInstalledApps";

/**
 * 환경 하나를 만들거나 고치는 대화 상자(2026-11-11). 환경은 따로 모아 보는 표 없이 배포된 에이전트의 「환경」 선택기에서 선택하고, 「편집」 · 「새 환경」이
 * 이 대화 상자를 연다(Claude Code 의 「클라우드 환경 편집」을 따른다).
 *
 * ⚠ 고칠 때(`environmentId`)는 호스팅을 글로만 보이고, 비밀을 바꿀 수 없는 사람에게는 비밀 단락이 읽기만 한다. 만들 때만 호스팅을 선택한다.
 * ⚠ 기본 환경 · 보관한 환경에는 「환경 보관」이 서지 않는다. 보관한 환경은 양식이 꺼진다. 삭제는 두지 않는다.
 * ⚠ 검사는 서버가 한다(도메인의 `environmentIssues`). 메타데이터 줄은 겹친 키가 저장할 때 합쳐지므로 보내기 전에 먼저 잰다.
 */
type Loaded =
    | { readonly kind: "loading" }
    | { readonly kind: "failed" }
    | { readonly kind: "ready"; readonly environment?: EnvironmentRow; readonly secretsEditable: boolean; readonly form: EnvironmentForm };

export function EnvironmentDialog({ open, onOpenChange, environmentId, onSaved, onArchived }: {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** 비우면 새 환경을 만든다 */
    readonly environmentId?: string;
    readonly onSaved: (environment: EnvironmentRow) => void;
    readonly onArchived?: (environment: EnvironmentRow) => void;
})
{
    const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
    const [form, setForm] = useState<EnvironmentForm | undefined>(undefined);
    const [issues, setIssues] = useState<ReadonlyArray<EnvironmentIssue>>([]);
    const [attempted, setAttempted] = useState(false);
    const [busy, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [archiving, setArchiving] = useState(false);
    const apps = useInstalledApps(open);

    useEffect(() =>
    {
        if (!open)
        {
            return;
        }

        setIssues([]);
        setAttempted(false);
        setError(null);

        if (environmentId === undefined)
        {
            const seed = formOf(blankEnvironmentDraft());

            setLoaded({ kind: "ready", secretsEditable: true, form: seed });
            setForm(seed);

            return;
        }

        setLoaded({ kind: "loading" });
        setForm(undefined);
        void environmentDetail(environmentId).then((detail) =>
        {
            if (detail === undefined)
            {
                setLoaded({ kind: "failed" });

                return;
            }

            const seed = formOf(detail.environment);

            setLoaded({ kind: "ready", environment: detail.environment, secretsEditable: detail.secretsEditable, form: seed });
            setForm(seed);
        });
    }, [open, environmentId]);

    const environment = loaded.kind === "ready" ? loaded.environment : undefined;
    const archived = environment?.archivedAt !== undefined;
    const editing = environmentId !== undefined;
    const metadataIssues = metadataRowIssues(attempted && form !== undefined ? form.metadata : []);

    const save = (): void =>
    {
        if (form === undefined)
        {
            return;
        }

        setAttempted(true);
        setError(null);

        if (hasMetadataIssues(metadataRowIssues(form.metadata)))
        {
            return;
        }

        const draft = draftOf(form);

        startTransition(async () =>
        {
            const result = await saveEnvironmentAction(draft, environmentId);

            setIssues(result.kind === "invalid" ? result.issues : []);

            if (result.kind === "failed")
            {
                setError(result.error);
            }

            if (result.kind === "saved")
            {
                toast.add({ title: editing ? "환경을 저장했어요" : "환경을 만들었어요", type: "success" });
                onSaved(result.environment);
                onOpenChange(false);
            }
        });
    };

    const archive = (): void =>
    {
        setArchiving(false);

        if (environmentId === undefined)
        {
            return;
        }

        const id = environmentId;

        startTransition(async () =>
        {
            const sent = await archiveEnvironmentAction(id);

            if (!sent.ok)
            {
                toast.add({ title: "보관하지 못했어요", description: sent.error, type: "error" });

                return;
            }

            toast.add({ title: "환경을 보관했어요", type: "success" });
            onArchived?.(sent.value);
            onOpenChange(false);
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[calc(100dvh-4rem)] flex-col gap-0 sm:max-w-3xl">
                <DialogHeader><DialogTitle>{editing ? "환경 편집" : "새 환경"}</DialogTitle></DialogHeader>
                <form
                    aria-label={editing ? "환경 편집" : "새 환경"}
                    className="flex min-h-0 flex-1 flex-col"
                    onSubmit={(event) =>
                    {
                        // ⚠ 대화 상자는 포털로 뜨지만 React 의 이벤트는 컴포넌트 나무를 따라 올라간다. 막지 않으면 이 저장이
                        //    바깥 양식(에이전트 배포하기)의 제출로도 번져 배포된 에이전트가 함께 만들어진다
                        event.preventDefault();
                        event.stopPropagation();
                        save();
                    }}
                >
                    <div className="min-h-0 flex-1 overflow-y-auto">
                        {loaded.kind === "failed" ? <ErrorText>환경을 읽지 못했어요. 다시 열어 주세요.</ErrorText> : null}
                        {loaded.kind === "loading" ? <p className="py-8 text-muted-foreground">환경을 읽는 중이에요.</p> : null}
                        {loaded.kind === "ready" && form !== undefined
                            ? (
                                <fieldset disabled={archived || busy} className="min-w-0 border-0 p-0">
                                    <EnvironmentSections
                                        form={form}
                                        issues={issues}
                                        metadataIssues={metadataIssues}
                                        apps={apps}
                                        hostingLocked={editing}
                                        secretsLocked={!loaded.secretsEditable}
                                        onChange={(patch) => setForm({ ...form, ...patch })}
                                    />
                                </fieldset>
                            )
                            : null}
                        {error === null ? null : <ErrorText>{error}</ErrorText>}
                    </div>
                    <DialogFooter className="items-center pt-4">
                        {environment === undefined || environment.isDefault || archived
                            ? null
                            : <Button type="button" variant="ghost" className="mr-auto text-destructive" onClick={() => setArchiving(true)}>환경 보관</Button>}
                        <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>닫기</Button>
                        <Button type="submit" disabled={busy || archived || form === undefined}>{editing ? "변경사항 저장" : "환경 만들기"}</Button>
                    </DialogFooter>
                </form>
                <AlertDialog open={archiving} onOpenChange={setArchiving}>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>환경을 보관할까요?</AlertDialogTitle>
                            <AlertDialogDescription>보관하면 고칠 수 없고 새로 배포할 때 선택할 수 없어요. 이미 쓰는 배포된 에이전트는 그대로 실행돼요.</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>닫기</AlertDialogCancel>
                            <AlertDialogAction onClick={archive}>보관하기</AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </DialogContent>
        </Dialog>
    );
}
