"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { consentItems, type AppPermission } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";

import { AppConsent, toggled } from "@/components/apps/AppConsent";
import { startConnection } from "@/components/apps/AppConnection";
import { ErrorText } from "@/components/screen/ErrorText";
import { addCustomConnectorAction } from "@/app/(app)/_lib/appActions";
import { uploadPlugin, type UploadPreview } from "@/lib/addedAppsApi";
import { paths } from "@/lib/paths";

import { storeConnectsOnAdd } from "../[id]/_lib/appDetail";

/**
 * 「추가 ▾」의 창 둘(2026-11-18, `docs/decisions/2026-11-18-앱은-스토어에서-오고-사람이-더하는-것은-업로드와-커스텀-커넥터뿐이다.md`).
 * 사람이 스토어 밖에서 직접 더하는 길은 이 둘뿐이다: 플러그인 업로드(zip)와 커스텀 커넥터(원격 MCP 주소).
 *
 * ⚠ 플러그인 업로드는 두 걸음이다. ZIP 을 읽어 든 것을 보이고, 청한 권한이 있으면 권한마다 켜고 끄는 동의(`AppConsent`)를 거쳐 추가한다.
 * ⚠ 커스텀 커넥터는 추가한 뒤 서버가 로그인을 요구하면(`oauth`) 곧바로 그 서비스의 로그인으로 간다(`storeConnectsOnAdd`, 스토어 앱 · 커넥터와 같은 규칙).
 *    로그인하지 않고 돌아오면 추가된 채 「미연결」과 「연결하기」가 선다. 연결이 필요 없거나 모르면 그 앱의 상세로 간다.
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
                            <FieldDescription>plugin.json과 mcp.json이 든 플러그인 ZIP을 올려 주세요. 5MB까지 올릴 수 있어요.</FieldDescription>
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

export function CustomConnectorDialog({ open, onOpenChange }: DialogProps)
{
    const router = useRouter();
    const [name, setName] = useState("");
    const [url, setUrl] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, startTransition] = useTransition();

    const close = (next: boolean): void =>
    {
        if (!next)
        {
            setName("");
            setUrl("");
            setError(null);
        }

        onOpenChange(next);
    };

    const add = (): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await addCustomConnectorAction(url.trim(), name.trim());

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            // ⚠ 로그인을 시작하면 그 서비스로 떠난다. 시작하지 못했거나 로그인이 필요 없으면 추가한 앱의 상세로 간다
            if (storeConnectsOnAdd(sent.value.auth) && (await startConnection(sent.value.appId)) === undefined)
            {
                return;
            }

            close(false);
            router.push(paths.app(sent.value.appId));
        });
    };

    return (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader><DialogTitle>커스텀 커넥터 추가</DialogTitle></DialogHeader>
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();
                        add();
                    }}
                >
                    <Field>
                        <FieldLabel htmlFor="custom-connector-name">이름</FieldLabel>
                        <Input id="custom-connector-name" value={name} maxLength={40} placeholder="비우면 주소에서 지어요" onChange={(event) => setName(event.target.value)} />
                    </Field>
                    <Field>
                        <FieldLabel htmlFor="custom-connector-url">원격 MCP 서버 URL</FieldLabel>
                        <Input id="custom-connector-url" type="url" value={url} placeholder="https://example.com/mcp" onChange={(event) => setUrl(event.target.value)} />
                        <FieldDescription>로그인이 필요한 서버면 추가한 뒤 그 서비스의 로그인으로 이동해요.</FieldDescription>
                    </Field>
                    {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => close(false)}>닫기</Button>
                        <Button type="submit" disabled={saving || url.trim() === ""}>추가</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
