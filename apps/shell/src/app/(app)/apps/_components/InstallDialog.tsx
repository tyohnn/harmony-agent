"use client";

import { useState, useTransition } from "react";

import { AppManifest, type AppPermission, consentItems, decodeManifest } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Textarea } from "@os-playground/ui/components/textarea";

import { AppConsent, toggled } from "@/components/apps/AppConsent";
import { ErrorText } from "@/components/screen/ErrorText";
import { installAppAction } from "@/app/(app)/_lib/appActions";

/**
 * 매니페스트로 앱 설치하기. 7단계의 앱(MCP 서버 + 번호만 실은 웹훅 + 읽기 API)을 매니페스트 JSON 으로 받는다.
 *
 * ⚠ 같은 번호로 다시 설치하면 매니페스트를 바꾼다.
 * ⚠ **설치는 두 걸음이다**(9단계). 매니페스트를 읽은 뒤 앱이 청한 권한마다 켜고 끄는 동의(`AppConsent`)를 보이고, 켠 것만 허용해 설치한다.
 * ⚠ 화면이 말을 보내거나 문맥을 붙이는 일은 권한이 아니다(`packages/apps/src/manifest.ts`).
 */
const EXAMPLE = JSON.stringify({ id: "my-app", name: "내 앱", server: { url: "https://example.com/mcp" }, permissions: ["conversation.read"] }, null, 4);

export function InstallDialog({ open, onOpenChange }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const [text, setText] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, startTransition] = useTransition();
    const [manifest, setManifest] = useState<{ readonly raw: unknown; readonly app: AppManifest } | null>(null);
    const [chosen, setChosen] = useState<ReadonlySet<AppPermission>>(new Set());

    const close = (next: boolean): void =>
    {
        if (!next)
        {
            setManifest(null);
            setError(null);
        }

        onOpenChange(next);
    };

    const review = (): void =>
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

        const decoded = decodeManifest(body);

        if (!decoded.ok)
        {
            setError(decoded.reason);

            return;
        }

        setError(null);
        setManifest({ raw: body, app: decoded.manifest });
        setChosen(new Set(decoded.manifest.permissions));
    };

    const install = (): void =>
    {
        if (manifest === null)
        {
            return;
        }

        setError(null);
        startTransition(async () =>
        {
            const sent = await installAppAction(manifest.raw, [...chosen]);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setText("");
            close(false);
        });
    };

    return (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader><DialogTitle>{manifest === null ? "앱 설치" : `${manifest.app.name}에 허용할 권한`}</DialogTitle></DialogHeader>
                {manifest === null
                    ? (
                        <Field>
                            <FieldLabel htmlFor="app-manifest">앱 설명 파일</FieldLabel>
                            <Textarea id="app-manifest" rows={10} className="font-mono text-[length:var(--ui-text-sm)]" placeholder={EXAMPLE} value={text} onChange={(event) => setText(event.target.value)} />
                            <FieldDescription>앱이 알려 준 JSON을 붙여 넣어 주세요.</FieldDescription>
                        </Field>
                    )
                    : <AppConsent items={consentItems(manifest.app, undefined, "install")} chosen={chosen} disabled={saving} onToggle={(permission, on) => setChosen((current) => toggled(current, permission, on))} />}
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                <DialogFooter>
                    {manifest === null
                        ? <Button variant="ghost" onClick={() => close(false)}>닫기</Button>
                        : <Button variant="ghost" onClick={() => setManifest(null)}>뒤로</Button>}
                    {manifest === null
                        ? <Button disabled={text.trim() === ""} onClick={review}>권한 보기</Button>
                        : <Button disabled={saving} onClick={install}>설치하기</Button>}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
