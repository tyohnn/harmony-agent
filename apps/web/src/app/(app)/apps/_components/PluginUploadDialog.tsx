"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { consentItems, type AppPermission } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";

import { AppConsent, toggled } from "@/components/apps/AppConsent";
import { ErrorText } from "@/components/screen/ErrorText";
import { uploadPlugin, type UploadPreview } from "@/lib/addedAppsApi";
import { paths } from "@/lib/paths";

/**
 * 「추가 ▾」의 「플러그인 업로드」(2026-11-18, `docs/decisions/2026-11-18-앱은-스토어에서-오고-사람이-더하는-것은-업로드와-커스텀-커넥터뿐이다.md`).
 * 사람이 스토어 밖에서 직접 더하는 두 길 가운데 하나다. 다른 하나는 `CustomConnectorDialog` 다.
 *
 * ⚠ 두 걸음이다. ZIP 을 읽어 든 것을 보이고, 청한 권한이 있으면 권한마다 켜고 끄는 동의(`AppConsent`)를 거쳐 추가한다.
 */
type DialogProps = { readonly open: boolean; readonly onOpenChange: (open: boolean) => void };

export function PluginUploadDialog({ open, onOpenChange }: DialogProps)
{
    const router = useRouter();
    const [file, setFile] = useState<File | null>(null);
    const [preview, setPreview] = useState<UploadPreview | null>(null);
    const [chosen, setChosen] = useState<ReadonlySet<AppPermission>>(new Set());
    const [error, setError] = useState<string | null>(null);
    const [saving, startTransition] = useTransition();

    const close = (next: boolean): void =>
    {
        if (!next)
        {
            setFile(null);
            setPreview(null);
            setError(null);
        }

        onOpenChange(next);
    };

    const install = (zip: File, granted: ReadonlyArray<AppPermission>): void =>
    {
        startTransition(async () =>
        {
            const sent = await uploadPlugin(zip, granted);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            close(false);
            router.push(paths.app(sent.value.preview.appId));
            router.refresh();
        });
    };

    const read = (): void =>
    {
        if (file === null)
        {
            return;
        }

        setError(null);
        startTransition(async () =>
        {
            const sent = await uploadPlugin(file);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            if (sent.value.preview.permissions.length === 0)
            {
                install(file, []);

                return;
            }

            setPreview(sent.value.preview);
            setChosen(new Set(sent.value.preview.permissions));
        });
    };

    return (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader><DialogTitle>{preview === null ? "플러그인 업로드" : `${preview.name}에 허용할 권한`}</DialogTitle></DialogHeader>
                {preview === null
                    ? (
                        <Field>
                            <FieldLabel htmlFor="plugin-zip">ZIP 파일</FieldLabel>
                            <Input id="plugin-zip" type="file" accept=".zip,application/zip" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                            <FieldDescription>plugin.json과 mcp.json이 든 ZIP이에요. 5MB까지 올릴 수 있어요.</FieldDescription>
                        </Field>
                    )
                    : <AppConsent items={consentItems({ permissions: preview.permissions }, undefined, "install")} chosen={chosen} disabled={saving} onToggle={(permission, on) => setChosen((current) => toggled(current, permission, on))} />}
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                <DialogFooter>
                    {preview === null
                        ? <Button variant="ghost" onClick={() => close(false)}>닫기</Button>
                        : <Button variant="ghost" onClick={() => setPreview(null)}>뒤로</Button>}
                    {preview === null || file === null
                        ? <Button disabled={saving || file === null} onClick={read}>업로드</Button>
                        : <Button disabled={saving} onClick={() => install(file, [...chosen])}>추가</Button>}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
