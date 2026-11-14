"use client";

import { useState } from "react";
import { Schema } from "effect";

import { Button } from "@os-playground/ui/components/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@os-playground/ui/components/command";
import { Popover, PopoverContent, PopoverTrigger } from "@os-playground/ui/components/popover";
import { Globe, Plus } from "@os-playground/ui/icons";

import { LogoTile } from "@/components/apps/LogoTile";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";
import { StoreConnectorRow } from "@/lib/store";

import { isServerUrl, serverNameFor } from "./pickers";

/**
 * 구성 › 「MCP 서버 추가」. 누르면 검색칸이 달린 목록이 서고, 조직이 스토어에서 쓸 수 있는 커넥터(로고 · 이름 · 주소)를 선택하거나
 * 주소를 그대로 적어 넣는다. 「주소 직접 넣기」는 이름과 주소를 따로 적는 옛 양식으로 간다.
 *
 * ⚠ 목록은 열 때 한 번 읽는다. 읽지 못하면 목록 없이 주소 입력만 남는다. 같은 이름의 서버가 이미 있으면 주소만 바뀐다(`withMcpServer`).
 */
export function McpPicker({ existing, onAdd, onManual }: {
    readonly existing: ReadonlyArray<string>;
    readonly onAdd: (server: { readonly name: string; readonly url: string }) => void;
    readonly onManual: () => void;
})
{
    const [open, setOpen] = useState(false);
    const [rows, setRows] = useState<ReadonlyArray<StoreConnectorRow> | undefined | null>(null);
    const [query, setQuery] = useState("");
    const typed = query.trim();
    const choose = (server: { readonly name: string; readonly url: string }): void =>
    {
        onAdd(server);
        setOpen(false);
        setQuery("");
    };

    return (
        <Popover
            open={open}
            onOpenChange={(next) =>
            {
                setOpen(next);

                if (next && rows === null)
                {
                    void read(Schema.Array(StoreConnectorRow), paths.storeConnectorsApi()).then(setRows);
                }
            }}
        >
            <PopoverTrigger render={<Button type="button" variant="ghost" />}><Plus data-icon="inline-start" aria-hidden />MCP 서버 추가</PopoverTrigger>
            <PopoverContent align="start" className="w-96 p-0">
                <Command>
                    <CommandInput aria-label="MCP 서버 검색" placeholder="MCP 서버를 찾거나 주소를 넣어요" value={query} onValueChange={setQuery} />
                    <CommandList>
                        <CommandEmpty>{rows === null ? "목록을 읽는 중이에요." : "맞는 서버가 없어요."}</CommandEmpty>
                        {isServerUrl(typed)
                            ? <CommandGroup><CommandItem value={`주소 ${typed}`} onSelect={() => choose({ name: serverNameFor(typed), url: typed })}><Globe aria-hidden />이 주소로 추가<span className="truncate text-muted-foreground">{typed}</span></CommandItem></CommandGroup>
                            : null}
                        <CommandGroup>
                            {(rows ?? []).filter((row) => row.connector.status !== "broken").map((row) => (
                                <CommandItem key={row.connector.id} value={`${row.connector.name} ${row.connector.url}`} data-connector={row.connector.slug} disabled={existing.includes(row.connector.slug)} onSelect={() => choose({ name: row.connector.slug, url: row.connector.url })}>
                                    <LogoTile name={row.connector.name} src={row.connector.logo} />
                                    <span className="flex min-w-0 flex-col">
                                        <span>{row.connector.name}</span>
                                        <span className="truncate text-[length:var(--ui-text-xs)] text-muted-foreground">{row.connector.url}</span>
                                    </span>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                        <CommandGroup>
                            <CommandItem value="주소 직접 넣기 이름과 주소" onSelect={() => { setOpen(false); onManual(); }}><Plus aria-hidden />주소 직접 넣기</CommandItem>
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}
