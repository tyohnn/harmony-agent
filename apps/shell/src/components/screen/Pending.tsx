"use client";

import { PendingText } from "@os-playground/blocks/pending";
import { Card } from "@os-playground/ui/components/card";
import { TableCell, TableRow } from "@os-playground/ui/components/table";

import { LogoTilePending } from "@/components/apps/LogoTile";

/**
 * 목록이 오기 전의 얼굴 조각. 화면은 **같은 표 · 같은 카드**를 그대로 세우고 값 영역만 이것으로 채운다(`.claude/rules/screens.md` 「정적 껍데기」).
 *
 * ⚠ 막대는 `PendingText` 라 글자의 줄 높이를 그대로 따른다. 값이 오면 같은 줄에 글자가 서서 줄 높이가 바뀌지 않는다.
 * ⚠ 줄 수는 모른다. 기다리는 동안 세 줄을 세우고, 값이 오면 그 수만큼 늘거나 준다. 위쪽 가장자리와 열의 폭은 그대로다.
 * ⚠ 기다리는 줄은 누를 것이 아니다. 읽는 사람에게는 표의 `aria-busy` 만 기다림을 알린다.
 */
const LENGTHS = [9, 6, 4, 7, 5, 8] as const;

const lengthAt = (index: number): number => LENGTHS[index % LENGTHS.length] ?? 6;

export const PENDING_ROWS = 3;

/** 표 본문의 기다리는 줄. 열마다 길이가 다른 막대 하나다. `last` 가 `"action"` 이면 맨 끝 칸은 버튼 영역이라 비운다 */
export function PendingTableRows({ columns, rows = PENDING_ROWS, last }: { readonly columns: number; readonly rows?: number; readonly last?: "action" })
{
    return (
        <>
            {Array.from({ length: rows }, (_, row) => (
                <TableRow key={row} aria-hidden data-pending="">
                    {Array.from({ length: columns }, (_, column) => (
                        <TableCell key={column}>
                            {last === "action" && column === columns - 1 ? null : <PendingText length={lengthAt(row + column)} />}
                        </TableCell>
                    ))}
                </TableRow>
            ))}
        </>
    );
}

/** 텍스트 줄의 기다리는 막대. 카드 안의 설명처럼 여러 줄일 때 쓴다 */
export function PendingLines({ lines = 2, className }: { readonly lines?: number; readonly className?: string })
{
    return (
        <span className={className} aria-hidden>
            {Array.from({ length: lines }, (_, line) => (
                <span key={line} className="block"><PendingText length={line === lines - 1 ? 12 : 24} /></span>
            ))}
        </span>
    );
}

/**
 * 카드 줄 목록(설치한 앱 · 스킬 · 연결 · 기본 앱)이 오기 전의 줄. 같은 카드 줄에 타일 · 이름 · 설명 영역만 막대로 선다.
 * 목록(`<ul>`)을 채운 화면과 함께 쓰는 경우는 이것을, 목록까지 기다리는 경우는 `PendingCardList` 를 쓴다.
 *
 * ⚠ `tile` 이면 이름 앞에 앱 로고 크기의 타일(`LogoTilePending`)이 선다. `detail` 이면 이름 밑에 작은 텍스트 한 줄이 선다. 채운 줄의 레이아웃과 맞춘다.
 */
export function PendingCardRows({ tile = false, detail = true }: { readonly tile?: boolean; readonly detail?: boolean })
{
    return (
        <>
            {[6, 9].map((length) => (
                <li key={length} aria-hidden>
                    <Card className="flex-row items-center gap-3 px-4 py-3">
                        {tile ? <LogoTilePending /> : null}
                        <span className="flex min-w-0 flex-col">
                            <span className="font-medium"><PendingText length={length} /></span>
                            {detail ? <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground"><PendingText length={length * 3} /></span> : null}
                        </span>
                    </Card>
                </li>
            ))}
        </>
    );
}

/**
 * 테두리 아래선만 있는 납작한 줄(`SkillsScreen` 의 `Row`)이 오기 전의 줄. 카드가 아니라 같은 줄 프레임(`px-1 py-3` · 아래선)에 선다.
 *
 * ⚠ 채운 줄과 높이를 맞추려고 타일 · 이름 · 설명 한 줄을 모두 세운다.
 */
export function PendingFlatRows()
{
    return (
        <>
            {[6, 9].map((length) => (
                <li key={length} aria-hidden>
                    <div className="flex items-center gap-3 border-b border-border px-1 py-3">
                        <LogoTilePending />
                        <div className="flex min-w-0 flex-1 flex-col">
                            <span className="font-medium"><PendingText length={length} /></span>
                            <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground"><PendingText length={length * 3} /></span>
                        </div>
                    </div>
                </li>
            ))}
        </>
    );
}

/** 카드 줄 목록 전체가 오기 전의 얼굴. 같은 이름의 목록에 `PendingCardRows` 가 선다 */
export function PendingCardList({ label, tile = false, detail = true }: { readonly label: string; readonly tile?: boolean; readonly detail?: boolean })
{
    return (
        <ul aria-label={label} aria-busy className="flex flex-col gap-2">
            <PendingCardRows tile={tile} detail={detail} />
        </ul>
    );
}

/**
 * 탭 · 칸의 본문이 오기 전. 무엇이 설지 모르는 곳(구성 · 설정)에 텍스트 줄 막대 몇 줄을 세워, 헤더와 탭 밑이 비어 보이지 않게만 한다.
 *
 * ⚠ 채운 본문과 높이가 같지 않다. 본문의 위쪽 가장자리만 같고, 밑으로 늘어나는 것은 값이 온 뒤다.
 */
export function PendingSection({ blocks = 2 }: { readonly blocks?: number })
{
    return (
        <div aria-hidden className="flex flex-col gap-6 pt-4">
            {Array.from({ length: blocks }, (_, block) => (
                <div key={block} className="flex flex-col gap-2">
                    <span className="font-medium"><PendingText length={6} /></span>
                    <PendingLines lines={3} className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]" />
                </div>
            ))}
        </div>
    );
}
