"use client";

import { useCallback, useEffect, useState } from "react";
import { Schema } from "effect";

import { AppManifest } from "@os-playground/apps";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Textarea } from "@os-playground/ui/components/textarea";
import { Blocks, Plus } from "@os-playground/ui/icons";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";

/**
 * 앱 › 설치한 앱. 7단계의 앱(MCP 서버 + 번호만 실은 웹훅 + 읽기 API)을 매니페스트로 설치하고, 설치한 앱을 보고 지운다.
 *
 * ⚠ 설치는 매니페스트 JSON 을 그대로 받는다. 같은 번호로 다시 설치하면 매니페스트를 바꾼다.
 * ⚠ 권한은 대화 읽기 · 메모리 읽기 둘이다. 화면이 말을 보내거나 문맥을 붙이는 일은 권한이 아니다(`packages/apps/src/manifest.ts`).
 */
const PERMISSION_LABELS: Readonly<Record<string, string>> = { "conversation.read": "대화 읽기", "memory.read": "메모리 읽기" };

const EXAMPLE = JSON.stringify({ id: "my-app", name: "내 앱", server: { url: "https://example.com/mcp" }, permissions: ["conversation.read"] }, null, 4);

function InstallDialog({ open, onOpenChange, onInstalled }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void; readonly onInstalled: () => void })
{
    const [text, setText] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const install = (): void =>
    {
        let body: unknown;

        try
        {
            body = JSON.parse(text);
        }
        catch
        {
            setError("JSON 형식을 확인해 주세요.");

            return;
        }

        setSaving(true);
        setError(null);
        void send(AppManifest, paths.appsApi(), json("POST", body)).then((sent) =>
        {
            setSaving(false);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setText("");
            onOpenChange(false);
            onInstalled();
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader><DialogTitle>앱 설치</DialogTitle></DialogHeader>
                <Field>
                    <FieldLabel htmlFor="app-manifest">매니페스트</FieldLabel>
                    <Textarea id="app-manifest" rows={10} className="font-mono text-[length:var(--ui-text-sm)]" placeholder={EXAMPLE} value={text} onChange={(event) => setText(event.target.value)} />
                    <FieldDescription>앱이 알려 준 JSON을 붙여 넣어 주세요.</FieldDescription>
                </Field>
                {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
                <DialogFooter>
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                    <Button disabled={saving || text.trim() === ""} onClick={install}>설치하기</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export function AppsScreen()
{
    const [apps, setApps] = useState<ReadonlyArray<AppManifest> | undefined | null>(null);
    const [installing, setInstalling] = useState(false);

    const load = useCallback((): void =>
    {
        void read(Schema.Array(AppManifest), paths.appsApi()).then(setApps);
    }, []);

    useEffect(load, [load]);

    const install = <Button onClick={() => setInstalling(true)}><Plus data-icon="inline-start" aria-hidden />앱 설치</Button>;

    return (
        <ScreenFrame title="설치한 앱" {...(apps === null || apps?.length === 0 ? {} : { actions: install })}>
            {apps === null
                ? null
                : apps === undefined
                    ? <p role="alert" className="text-destructive">앱 목록을 읽지 못했어요. 새로 고쳐 주세요.</p>
                    : apps.length === 0
                        ? <EmptyState media={<Blocks className="size-6" aria-hidden />} title="아직 설치한 앱이 없어요" action={install} />
                        : (
                            <ul aria-label="설치한 앱" className="flex flex-col gap-2">
                                {apps.map((app) => (
                                    <li key={app.id}>
                                        <Card className="flex-row items-center gap-3 px-4 py-3">
                                            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted font-semibold">{app.name.slice(0, 1)}</span>
                                            <span className="flex min-w-0 flex-col">
                                                <span className="font-medium">{app.name}</span>
                                                <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{app.description ?? app.server.url}</span>
                                            </span>
                                            <span className="ml-auto flex shrink-0 items-center gap-1">
                                                {app.permissions.map((permission) => <Badge key={permission} variant="outline">{PERMISSION_LABELS[permission] ?? permission}</Badge>)}
                                                <Button variant="ghost" size="sm" onClick={() => void fetch(paths.appApi(app.id), { method: "DELETE" }).then(load)}>지우기</Button>
                                            </span>
                                        </Card>
                                    </li>
                                ))}
                            </ul>
                        )}
            <InstallDialog open={installing} onOpenChange={setInstalling} onInstalled={load} />
        </ScreenFrame>
    );
}
