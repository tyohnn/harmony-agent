"use client";

import { AtSign, Blocks, FileText, Hash, X } from "@os-playground/ui/icons";

import { mentionDetail, mentionKey, type Mention, type MentionCandidate } from "@/lib/mentions";

/** 종류마다 줄 왼쪽에 서는 아이콘 */
const KIND_ICON = { file: FileText, channel: Hash, app: Blocks } as const;

/** 입력칸 위의 멘션 칩. 고른 파일 · 채널 · 앱이 하나씩 서고 각각 빼는 단추가 있다 */
export function MentionChips({ mentions, onRemove }: { readonly mentions: ReadonlyArray<Mention>; readonly onRemove: (mention: Mention) => void })
{
    return mentions.map((mention) => (
        <span key={mentionKey(mention)} data-slot="mention-chip" className="flex h-7 items-center gap-1 rounded-md border border-border bg-muted px-2 text-[length:var(--ui-text-xs)]">
            <AtSign className="size-3 shrink-0" aria-hidden />
            <span className="max-w-48 truncate">{mention.label}</span>
            <button type="button" aria-label={`${mention.label} 빼기`} className="rounded p-0.5 hover:bg-background" onClick={() => onRemove(mention)}>
                <X className="size-3" aria-hidden />
            </button>
        </span>
    ));
}

/** 후보 한 줄. 왼쪽 끝의 아이콘이 종류(파일 · 채널 · 앱)를 말하고, 파일만 오른쪽에 공간 · 경로가 흐리게 선다 */
function MentionRow({ candidate }: { readonly candidate: MentionCandidate })
{
    const Icon = KIND_ICON[candidate.kind];
    const detail = mentionDetail(candidate);

    return (
        <>
            <Icon aria-hidden className="size-4 shrink-0 self-center text-muted-foreground" />
            <span className="truncate">{candidate.label}</span>
            {detail === undefined ? null : <span className="ml-auto min-w-0 truncate text-[length:var(--ui-text-xs)] text-muted-foreground">{detail}</span>}
        </>
    );
}

/** `@` 뒤의 글로 거른 후보 목록. 슬래시 명령 목록과 같은 모양이다 */
export function MentionList({ found, highlight, onPick }: { readonly found: ReadonlyArray<MentionCandidate>; readonly highlight: number; readonly onPick: (candidate: MentionCandidate) => void })
{
    return (
        <ul role="listbox" aria-label="멘션" className="flex max-h-56 flex-col overflow-y-auto rounded-lg border border-border bg-popover py-1 text-[length:var(--ui-text-sm)]">
            {found.length === 0
                ? <li className="px-3 py-1.5 text-muted-foreground">맞는 파일 · 채널 · 앱이 없어요.</li>
                : found.map((candidate, index) => (
                    <li key={mentionKey(candidate)} role="option" aria-selected={index === highlight}>
                        <button type="button" className={`flex w-full min-w-0 items-baseline gap-2 px-3 py-1.5 text-left ${index === highlight ? "bg-muted" : ""}`} onMouseDown={(event) => event.preventDefault()} onClick={() => onPick(candidate)}>
                            <MentionRow candidate={candidate} />
                        </button>
                    </li>
                ))}
        </ul>
    );
}
