"use client";

import { useEffect, useState } from "react";
import { Schema } from "effect";

import { connectNote } from "@/lib/mcp-tab";
import { paths } from "@/lib/paths";
import { json, send } from "@/lib/request";
import type { DevConnectorRow, VersionView } from "@/lib/store";

import type { ConnectBusy } from "./ConnectSheet";

/**
 * MCP 탭의 커넥터 일(다시 스캔 · 도메인 확인 · 등록 · OAuth 연결하기와 끊기)과 그 진행 · 알림. 끝나면 커넥터 목록을 다시 읽고(`reload`) 제출의 검사도
 * 다시 호출한다(`onChanged`).
 *
 * ⚠ 「연결하기」는 인가 서버로 떠났다가 콘솔의 콜백을 지나 `?tab=mcp&connector-connect=<이유>` 으로 돌아온다. 돌아오면 이유를 알리고(`onReturned`)
 *    주소의 표시를 삭제해 새로 고쳐도 다시 표시되지 않게 한다.
 */
const Registered = Schema.Struct({ connector: Schema.Struct({ id: Schema.String }) });

const Authorization = Schema.Struct({ authorizationUrl: Schema.String });

interface ConnectorActionsInput
{
    readonly row: DevConnectorRow | undefined;
    readonly version: VersionView;
    readonly reload: () => void;
    readonly onChanged: () => void;
    readonly onReturned: () => void;
}

export function useConnectorActions({ row, version, reload, onChanged, onReturned }: ConnectorActionsInput)
{
    const [busy, setBusy] = useState<ConnectBusy>(null);
    const [note, setNote] = useState<string | null>(null);
    const server = version.read.server;

    // 인가 서버에서 돌아왔으면 그 이유를 알리고 시트를 연다. 주소의 표시는 삭제해 새로 고쳐도 다시 표시되지 않게 한다
    useEffect(() =>
    {
        const url = new URL(window.location.href);
        const returned = connectNote(url.searchParams.get("connector-connect"));

        if (returned !== undefined)
        {
            setNote(returned);
            onReturned();
            url.searchParams.delete("connector-connect");
            window.history.replaceState(null, "", `${url.pathname}${url.search}`);
        }
    }, [onReturned]);

    const act = (kind: Exclude<ConnectBusy, null>, run: () => Promise<{ readonly ok: boolean; readonly error?: string }>, done: string, failed: string): void =>
    {
        setBusy(kind);
        setNote(null);
        void run().then((sent) =>
        {
            setBusy(null);
            setNote(sent.ok ? done : sent.error ?? failed);
            reload();
            onChanged();
        });
    };

    const scan = (): void =>
    {
        if (row !== undefined)
        {
            act("scan", () => send(Schema.Unknown, paths.devConnectorScanApi(row.connector.id), { method: "POST" }), "다시 스캔했어요.", "스캔하지 못했어요. 잠시 뒤 다시 스캔해 주세요.");
        }
    };

    const verify = (base: string): void =>
    {
        if (row !== undefined)
        {
            act("verify", () => send(Schema.Unknown, paths.devConnectorVerifyApi(row.connector.id), json("POST", { base: base.trim() })), "도메인을 확인했어요.", "도메인을 확인하지 못했어요. 잠시 뒤 다시 확인해 주세요.");
        }
    };

    const connect = (): void =>
    {
        if (row === undefined)
        {
            return;
        }

        setBusy("connect");
        setNote(null);
        void send(Authorization, paths.devConnectorConnectApi(row.connector.id), json("POST", { returnTo: `${window.location.pathname}?tab=mcp` })).then((sent) =>
        {
            if (sent.ok)
            {
                window.location.assign(sent.value.authorizationUrl);

                return;
            }

            setBusy(null);
            setNote(sent.error);
        });
    };

    const disconnect = (): void =>
    {
        if (row !== undefined)
        {
            act("disconnect", () => send(Schema.Unknown, paths.devConnectorConnectApi(row.connector.id), { method: "DELETE" }), "연결을 끊었어요.", "연결을 끊지 못했어요. 잠시 뒤 다시 끊어 주세요.");
        }
    };

    const register = (): void =>
        act("register", () => send(Registered, paths.devConnectorsApi(), json("POST", { url: server.url, name: version.read.displayName, slug: version.read.appId })), "커넥터를 등록하고 스캔했어요.", "등록하지 못했어요. 잠시 뒤 다시 등록해 주세요.");

    return { busy, note, scan, verify, connect, disconnect, register };
}
