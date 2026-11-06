"use client";

import { use, useEffect, useState } from "react";
import { Schema } from "effect";

import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Textarea } from "@os-playground/ui/components/textarea";

import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";
import { DevBundleView } from "@/lib/store";

/**
 * 앱 하나의 플레이그라운드(7d-5). 판을 골라 지금 조직에 써 보는 판으로 설치하고, 창의 「앱 열기」로 첫 말을 채운 새 세션 열기 화면을 연다.
 *
 * ⚠ **대화는 창에서 한다.** 세션 화면(도구 호출 · 승인 · 앱 화면)은 창의 것이고 콘솔에 다시 짓지 않는다.
 * ⚠ 써 보는 판은 지금 조직의 같은 번호 앱(스토어로 설치한 판 포함)을 바꾼다. 다른 사람이 만든 같은 번호의 앱이 있으면 409 다.
 * ⚠ 세션에는 조직에 설치한 다른 앱도 함께 붙는다. 그 판 하나만 붙인 세션은 아직 없다.
 */
const Installed = Schema.Struct({ appId: Schema.String });

export function Playground({ params }: { readonly params: Promise<{ appId: string }> })
{
    const { appId } = use(params);
    const [bundle, setBundle] = useState<DevBundleView | null | undefined>(undefined);
    const [versionId, setVersionId] = useState("");
    const [prompt, setPrompt] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() =>
    {
        void read(Schema.Array(DevBundleView), paths.devAppsApi()).then((rows) =>
        {
            const found = rows?.find((row) => row.bundle.appId === appId) ?? null;

            setBundle(found);
            setVersionId(found?.versions[0]?.id ?? "");
            setPrompt(found?.versions[0]?.read.prompts[0] ?? "");
        });
    }, [appId]);

    if (bundle === undefined || bundle === null)
    {
        return null;
    }

    const open = (): void =>
    {
        setBusy(true);
        setError(null);
        void send(Installed, paths.devVersionInstallApi(versionId), json("POST", {})).then((sent) =>
        {
            setBusy(false);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            window.location.assign(paths.shellOpenApp(sent.value.appId, prompt));
        });
    };

    return (
        <Card className="gap-4 px-4 py-4" data-slot="playground">
            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">고른 판을 지금 조직에 써 보는 판으로 설치하고, 창에서 첫 말을 채운 새 세션을 열어요. 대화와 도구 호출은 창에서 이어져요.</p>
            <Field>
                <FieldLabel htmlFor="playground-version">판</FieldLabel>
                <NativeSelect id="playground-version" value={versionId} onChange={(event) => setVersionId(event.target.value)}>
                    {bundle.versions.map((version) => <NativeSelectOption key={version.id} value={version.id}>판 {version.read.version}</NativeSelectOption>)}
                </NativeSelect>
            </Field>
            <Field>
                <FieldLabel htmlFor="playground-prompt">첫 말</FieldLabel>
                <Textarea id="playground-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={3} />
                <FieldDescription>묶음의 해 볼 말이 처음에 채워져 있어요.</FieldDescription>
            </Field>
            {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
            <div><Button disabled={busy || versionId === "" || prompt.trim() === ""} onClick={open}>창에서 써 보기</Button></div>
        </Card>
    );
}
