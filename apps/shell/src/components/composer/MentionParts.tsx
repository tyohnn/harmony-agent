"use client";

import { AtSign, Blocks, FileText, Hash, X } from "@os-playground/ui/icons";

import type { MentionPopoverItem } from "@os-playground/blocks/mention-popover";

import { mentionDetail, mentionKey, type Mention, type MentionCandidate } from "@/lib/mentions";

/** 종류마다 줄 왼쪽에 서는 아이콘 */
const KIND_ICON = { file: FileText, channel: Hash, app: Blocks } as const;

/** 입력칸 위의 멘션 칩. 선택한 파일 · 채널 · 앱이 하나씩 서고 각각 빼는 단추가 있다 */
export function MentionChips({ mentions, onRemove }: { readonly mentions: ReadonlyArray<Mention>; readonly onRemove: (mention: Mention) => void })
{
    return mentions.map((mention) => (
        <span key={mentionKey(mention)} data-slot="mention-chip" className="flex h-7 items-center gap-1 rounded-md border border-border bg-muted px-2 text-[length:var(--ui-text-xs)]">
            <AtSign className="size-3 shrink-0" aria-hidden />
            <span className="max-w-48 truncate">{mention.label}</span>
            <button type="button" aria-label={`${mention.label} 제거`} className="rounded p-0.5 hover:bg-background" onClick={() => onRemove(mention)}>
                <X className="size-3" aria-hidden />
            </button>
        </span>
    ));
}

/** 후보 하나를 블록 `MentionPopover` 의 줄로 옮긴다. 왼쪽 아이콘이 종류(파일 · 채널 · 앱)를 말하고, 파일만 오른쪽에 공간 · 경로가 흐리게 선다 */
export const mentionItem = (candidate: MentionCandidate): MentionPopoverItem =>
{
    const Icon = KIND_ICON[candidate.kind];
    const detail = mentionDetail(candidate);

    return { key: mentionKey(candidate), label: candidate.label, icon: <Icon className="size-3.5" />, ...(detail === undefined ? {} : { detail }) };
};
