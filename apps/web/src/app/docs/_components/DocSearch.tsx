"use client";

import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";

import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@os-playground/ui/components/command";
import { Kbd, KbdGroup } from "@os-playground/ui/components/kbd";
import { FileText, Hash, Search } from "@os-playground/ui/icons";

import type { SearchEntry } from "../_lib/load";
import { docHref } from "../_lib/nav";

/** 머리의 검색 칸. 누르거나 ⌘K(Ctrl+K)로 문서 검색 창을 연다 */
export function DocSearch({ index }: { readonly index: Promise<ReadonlyArray<SearchEntry>> })
{
    const entries = use(index);
    const router = useRouter();
    const [open, setOpen] = useState(false);

    useEffect(() =>
    {
        const onKey = (event: KeyboardEvent) =>
        {
            if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey))
            {
                event.preventDefault();
                setOpen((value) => !value);
            }
        };

        window.addEventListener("keydown", onKey);

        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const go = (href: string) =>
    {
        setOpen(false);
        router.push(href);
    };

    return (
        <>
            <DocSearchButton onClick={() => setOpen(true)} />
            <CommandDialog open={open} onOpenChange={setOpen} title="문서 검색" description="페이지와 제목을 찾습니다">
                <Command>
                    <CommandInput placeholder="무엇을 찾고 있나요?" />
                    <CommandList>
                        <CommandEmpty>찾는 문서가 없어요.</CommandEmpty>
                        {groupsOf(entries).map(([group, pages]) => (
                            <CommandGroup key={group} heading={group}>
                                {pages.map((page) => (
                                    <SearchPage key={page.slug} page={page} onSelect={go} />
                                ))}
                            </CommandGroup>
                        ))}
                    </CommandList>
                </Command>
            </CommandDialog>
        </>
    );
}

function SearchPage({ page, onSelect }: { readonly page: SearchEntry; readonly onSelect: (href: string) => void })
{
    const href = docHref(page.slug);

    return (
        <>
            <CommandItem value={`${page.title} ${page.description}`} onSelect={() => onSelect(href)}>
                <FileText aria-hidden />
                <span className="flex min-w-0 flex-col">
                    <span className="truncate">{page.title}</span>
                    <span className="truncate text-xs text-muted-foreground">{page.description}</span>
                </span>
            </CommandItem>
            {page.headings.map((heading) => (
                <CommandItem key={heading.id} value={`${page.title} ${heading.text}`} onSelect={() => onSelect(`${href}#${heading.id}`)}>
                    <Hash aria-hidden />
                    <span className="truncate">
                        <span className="text-muted-foreground">{page.title} › </span>
                        {heading.text}
                    </span>
                </CommandItem>
            ))}
        </>
    );
}

const groupsOf = (entries: ReadonlyArray<SearchEntry>): ReadonlyArray<readonly [string, ReadonlyArray<SearchEntry>]> =>
{
    const groups = new Map<string, Array<SearchEntry>>();

    for (const entry of entries)
    {
        groups.set(entry.group, [...(groups.get(entry.group) ?? []), entry]);
    }

    return [...groups.entries()];
};

/** 검색 칸의 모양. 색인을 기다리는 동안에도 같은 칸이 선다(`onClick` 이 없으면 눌러도 아무것도 하지 않는다) */
export function DocSearchButton({ onClick }: { readonly onClick?: () => void })
{
    return (
        <button
            type="button"
            onClick={onClick}
            className="flex h-9 w-full max-w-sm items-center gap-2 rounded-lg border border-border bg-muted/50 px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
            <Search aria-hidden className="size-4" />
            <span className="flex-1 text-left">문서 검색</span>
            <KbdGroup className="hidden sm:inline-flex">
                <Kbd>⌘</Kbd>
                <Kbd>K</Kbd>
            </KbdGroup>
        </button>
    );
}
