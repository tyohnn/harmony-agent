"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Input } from "@os-playground/ui/components/input";
import { MoreActions, Plus } from "@os-playground/ui/icons";

import { disconnectAppAction, renameConnectionAction } from "@/app/(app)/_lib/connectionActions";
import { KeyDialog } from "@/components/apps/AppConnection";
import { keyAction, type ConnectionInfo } from "@/components/apps/connection";
import { PANEL_LABELS } from "@/components/apps/connectorRows";
import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import type { StoreConnectorRow } from "@/lib/store";

import type { HeaderStatus } from "./connector-detail";

/** 연결 이름을 고치는 작은 다이얼로그. 앱 번호는 그대로다 */
function RenameDialog({ appId, name, onClose }: { readonly appId: string; readonly name: string; readonly onClose: () => void })
{
    const [draft, setDraft] = useState(name);
    const [saving, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const save = (): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await renameConnectionAction(appId, draft);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            onClose();
        });
    };

    return (
        <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader><DialogTitle>이름 바꾸기</DialogTitle></DialogHeader>
                <Input aria-label={`${name} 연결 이름`} value={draft} onChange={(event) => setDraft(event.target.value)} autoFocus />
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                <DialogFooter>
                    <Button variant="ghost" disabled={saving} onClick={onClose}>닫기</Button>
                    <Button disabled={saving || draft.trim() === ""} onClick={save}>저장하기</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/**
 * 설치한 커넥터의 `···` 메뉴. 연결 · 끊기 · 다른 계정 연결하기 · 이름 바꾸기를 모은다(옛 상세가 본문에 늘어놓던 것).
 *
 * ⚠ 연결이 하나면 그 연결의 항목이 바로 서고, 여럿이면 연결 이름 밑에 연결마다 모인다. 이름 바꾸기는 여럿일 때만 선다.
 * ⚠ 헤더의 연결하기 · 다시 연결하기 버튼이 맡은 연결의 「API 키 넣기」는 헤더에 있어 메뉴에서 뺀다. 연결한 뒤의 「API 키 바꾸기」와 「연결 끊기」는 여기다.
 * ⚠ 맺고 끊을 수 없는 사람(`manageable: false`)에게는 그 연결의 항목을 세우지 않는다.
 */
export function ConnectorMenu({ row, infos, status, onAnother }: {
    readonly row: StoreConnectorRow;
    readonly infos: Readonly<Record<string, ConnectionInfo | undefined>>;
    readonly status: HeaderStatus;
    readonly onAnother: () => void;
})
{
    const router = useRouter();
    const [keying, setKeying] = useState<string | undefined>(undefined);
    const [renaming, setRenaming] = useState<{ readonly appId: string; readonly name: string } | undefined>(undefined);
    const [, startTransition] = useTransition();
    const { connector, connections } = row;
    const many = connections.length > 1;
    const focused = status.kind === "connect" || status.kind === "reconnect" ? status.appId : undefined;

    const disconnect = (appId: string): void =>
    {
        startTransition(async () =>
        {
            await disconnectAppAction(appId, undefined);
        });
    };

    const keyingName = connections.find(({ appId }) => appId === keying);

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label={`${connector.name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-52">
                    {connections.map(({ appId, label }) =>
                    {
                        const info = infos[appId];
                        const name = label ?? connector.name;
                        const manageable = info?.manageable !== false;
                        const key = info === undefined || appId === focused ? undefined : keyAction(info);
                        const attached = info !== undefined && info.protected && info.state !== "not-connected";
                        const items = manageable
                            ? [
                                key === undefined ? null : <DropdownMenuItem key="key" onClick={() => setKeying(appId)}>{key}</DropdownMenuItem>,
                                many ? <DropdownMenuItem key="rename" onClick={() => setRenaming({ appId, name })}>이름 바꾸기</DropdownMenuItem> : null,
                                attached ? <DropdownMenuItem key="disconnect" onClick={() => disconnect(appId)}>{PANEL_LABELS.disconnect}</DropdownMenuItem> : null,
                            ].filter((item) => item !== null)
                            : [];

                        return items.length === 0
                            ? null
                            : <DropdownMenuGroup key={appId}>{many ? <DropdownMenuLabel>{name}</DropdownMenuLabel> : null}{items}</DropdownMenuGroup>;
                    })}
                    <DropdownMenuItem onClick={onAnother}><Plus aria-hidden />다른 계정 연결하기</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => router.push(paths.apps())}>설치한 앱에서 보기</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            {keying === undefined ? null : <KeyDialog appId={keying} appName={keyingName?.label ?? connector.name} open onOpenChange={(open) => (open ? undefined : setKeying(undefined))} onSaved={() => setKeying(undefined)} />}
            {renaming === undefined ? null : <RenameDialog appId={renaming.appId} name={renaming.name} onClose={() => setRenaming(undefined)} />}
        </>
    );
}
