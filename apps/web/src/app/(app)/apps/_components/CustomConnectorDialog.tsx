"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";

import { startConnection } from "@/components/apps/AppConnection";
import { ErrorText } from "@/components/screen/ErrorText";
import { addCustomConnectorAction } from "@/app/(app)/_lib/appActions";
import { paths } from "@/lib/paths";

import { storeConnectsOnAdd } from "../[id]/_lib/appDetail";

/**
 * 「추가 ▾」의 「커스텀 커넥터 추가」(2026-11-18). 원격 MCP 서버의 주소로 사람의 줄에 앱을 더한다.
 *
 * ⚠ 추가한 뒤 서버가 로그인을 요구하면(`oauth`) 곧바로 그 서비스의 로그인으로 간다(`storeConnectsOnAdd`, 스토어 앱 · 커넥터와 같은 규칙).
 *    로그인하지 않고 돌아오면 추가된 채 「미연결」과 「연결하기」가 선다. 연결이 필요 없거나 모르면 그 앱의 상세로 간다.
 */
type DialogProps = { readonly open: boolean; readonly onOpenChange: (open: boolean) => void };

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
                        <FieldLabel htmlFor="custom-connector-name">이름 (선택)</FieldLabel>
                        <Input id="custom-connector-name" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
                    </Field>
                    <Field>
                        <FieldLabel htmlFor="custom-connector-url">MCP 서버 주소</FieldLabel>
                        <Input id="custom-connector-url" type="url" value={url} placeholder="https://example.com/mcp" onChange={(event) => setUrl(event.target.value)} />
                        <FieldDescription>로그인이 필요하면 추가한 뒤 로그인 화면으로 이동해요.</FieldDescription>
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
