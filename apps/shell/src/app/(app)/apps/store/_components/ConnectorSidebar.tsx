import Link from "next/link";

import { Badge } from "@os-playground/ui/components/badge";
import { ExternalLink } from "@os-playground/ui/icons";

import type { SideField, SideValue } from "./connector-detail";

const LINK_CLASS = "inline-flex items-center gap-1 underline-offset-4 hover:underline";

function Value({ value }: { readonly value: SideValue })
{
    switch (value.kind)
    {
        case "text":
            return <span>{value.text}</span>;
        case "link":
            return <a href={value.href} target="_blank" rel="noreferrer" className={LINK_CLASS}>{value.text}<ExternalLink className="size-3.5" aria-hidden /></a>;
        case "chips":
            return <span className="flex flex-wrap gap-2">{value.chips.map((chip) => <Badge key={chip} variant="secondary">{chip}</Badge>)}</span>;
        case "code":
            return <code className="break-all font-mono text-[length:var(--ui-text-sm)]">{value.text}</code>;
        case "links":
            return (
                <ul className="flex flex-col gap-1">
                    {value.links.map((link) => (
                        <li key={link.text}>
                            {link.href === undefined
                                ? link.text
                                : link.href.startsWith("/")
                                    ? <Link href={link.href} className={LINK_CLASS}>{link.text}</Link>
                                    : <a href={link.href} target="_blank" rel="noreferrer" className={LINK_CLASS}>{link.text}<ExternalLink className="size-3.5" aria-hidden /></a>}
                        </li>
                    ))}
                </ul>
            );
    }
}

/** 옆 정보: 작은 라벨 위에 값이 서는 칸들. 값이 없는 칸은 `sideFields` 가 이미 빼서 여기서는 있는 것만 그린다 */
export function ConnectorSidebar({ fields }: { readonly fields: ReadonlyArray<SideField> })
{
    return (
        <aside aria-label="커넥터 정보" className="flex min-w-0 flex-col gap-5 text-[length:var(--ui-text-sm)]">
            {fields.map((field) => (
                <section key={field.key} data-field={field.key} className="flex flex-col gap-1.5">
                    <h2 className="text-[length:var(--ui-text-xs)] tracking-wide text-muted-foreground">{field.label}</h2>
                    <Value value={field.value} />
                </section>
            ))}
        </aside>
    );
}
