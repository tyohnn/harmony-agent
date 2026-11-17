"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { ActionBar } from "@os-playground/blocks/action-bar";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Button } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";
import { Eye, MoreHorizontal } from "@os-playground/ui/icons";

import { PendingTableRows } from "@/components/screen/Pending";

import { IdCell } from "./IdCell";
import { Quickview, type QuickviewSpec } from "./Quickview";
import { headerState, prune, toggleAll, toggleId } from "./selection";

/**
 * 목록 표의 공통 프레임. 에이전트 · 배포 · 세션 · 환경 목록이 모두 이 프레임 위에 선다(Console 의 목록 무늬).
 *
 * - 번호 칸(고정폭 · 가운데 줄임 · 누르면 복사), 줄 끝의 항상 보이는 `···` 메뉴, 줄에 마우스를 업로드하면 나오는 「빠른 보기」.
 * - 줄 선택: 헤더 칸과 줄 칸, 선택하면 아래 가운데에 일괄 작업 띠가 열린다. 띠에는 `bulk` 를 켠 작업만 선다.
 * - 값이 오기 전(`rows === null`)에는 같은 표 프레임에 막대 줄이 선다.
 *
 * ⚠ 작업(`RowAction`) 하나가 줄 메뉴와 일괄 띠를 함께 먹인다. `show` 는 줄마다 그 작업이 맞는지 구분하고, 띠에서는 맞는 줄만 넘긴다.
 * ⚠ `confirm` 이 있으면 실행 전에 확인 다이얼로그를 연다. 끝나면 목록에 다시 읽으라고 알린다(`onChanged`).
 * ⚠ 줄 전체가 눌리는 표라서 안쪽 버튼(번호 · 칸 · 메뉴)는 누름이 줄로 번지지 않게 막는다.
 */
export interface Column<T>
{
    readonly id: string;
    readonly header: string;
    readonly cell: (row: T) => ReactNode;
    readonly className?: string;
}

export interface ConfirmCopy
{
    readonly title: string;
    readonly description: string;
    readonly action: string;
}

export interface RowAction<T>
{
    readonly id: string;
    readonly label: string;
    readonly tone?: "danger";
    /** 이 줄에 맞는 작업인가. 비우면 모든 줄에 맞는다 */
    readonly show?: (row: T) => boolean;
    /** 켜면 일괄 띠에도 선다 */
    readonly bulk?: boolean;
    readonly confirm?: (rows: ReadonlyArray<T>) => ConfirmCopy;
    readonly run: (rows: ReadonlyArray<T>) => Promise<void> | void;
}

interface Pending<T>
{
    readonly action: RowAction<T>;
    readonly rows: ReadonlyArray<T>;
}

export interface ResourceTableProps<T>
{
    /** 표의 이름(`aria-label`) */
    readonly label: string;
    /** `null` 이면 값을 기다리는 중이다 */
    readonly rows: ReadonlyArray<T> | null;
    readonly getId: (row: T) => string;
    /** 줄을 가리키는 짧은 이름. 줄 메뉴 · 선택 칸의 이름이 된다 */
    readonly rowName: (row: T) => string;
    /** 보이는 번호. 주면 번호 칸이 첫 열에 선다 */
    readonly displayId?: (row: T) => string;
    readonly columns: ReadonlyArray<Column<T>>;
    /** 줄을 누르면 가는 곳 */
    readonly rowHref?: (row: T) => string;
    readonly actions?: ReadonlyArray<RowAction<T>>;
    readonly quickview?: QuickviewSpec<T>;
    /** 흐리게 보일 줄(보관한 것) */
    readonly muted?: (row: T) => boolean;
    /** 줄이 하나도 없을 때 표 대신 서는 것 */
    readonly empty: ReactNode;
    readonly pendingRows?: number;
    /** 작업이 끝났을 때 목록을 다시 읽는다 */
    readonly onChanged?: () => void;
}

const stop = { onClick: (event: { stopPropagation: () => void }) => event.stopPropagation() } as const;

export function ResourceTable<T>({ label, rows, getId, rowName, displayId, columns, rowHref, actions = [], quickview, muted, empty, pendingRows, onChanged }: ResourceTableProps<T>)
{
    const router = useRouter();
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
    const [quick, setQuick] = useState<string | null>(null);
    const [pending, setPending] = useState<Pending<T> | null>(null);
    const [busy, setBusy] = useState(false);
    const ids = rows?.map(getId) ?? [];
    // 목록이 바뀌어 사라진 줄은 선택한 채로 두지 않는다
    const kept = prune(selected, ids);
    const selectable = actions.some((action) => action.bulk === true);
    const chosen = (rows ?? []).filter((row) => kept.has(getId(row)));
    const columnCount = columns.length + (displayId === undefined ? 0 : 1) + (selectable ? 1 : 0) + 1;

    const execute = async (action: RowAction<T>, target: ReadonlyArray<T>): Promise<void> =>
    {
        setPending(null);
        setBusy(true);

        try
        {
            await action.run(target);
        }
        finally
        {
            setBusy(false);
            setSelected(new Set());
            onChanged?.();
        }
    };

    const start = (action: RowAction<T>, target: ReadonlyArray<T>): void =>
    {
        if (target.length === 0)
        {
            return;
        }

        if (action.confirm === undefined)
        {
            void execute(action, target);

            return;
        }

        setPending({ action, rows: target });
    };

    if (rows !== null && rows.length === 0)
    {
        return <>{empty}</>;
    }

    const copy = pending === null ? undefined : pending.action.confirm?.(pending.rows);

    return (
        <>
            <Table aria-label={label} aria-busy={rows === null || undefined}>
                <TableHeader>
                    <TableRow>
                        {selectable
                            ? (
                                <TableHead className="w-10">
                                    <Checkbox
                                        aria-label="모두 선택"
                                        disabled={rows === null}
                                        checked={headerState(kept, ids) === true}
                                        indeterminate={headerState(kept, ids) === "mixed"}
                                        onCheckedChange={() => setSelected(toggleAll(kept, ids))}
                                    />
                                </TableHead>
                            )
                            : null}
                        {displayId === undefined ? null : <TableHead>번호</TableHead>}
                        {columns.map((column) => <TableHead key={column.id} className={column.className}>{column.header}</TableHead>)}
                        <TableHead className="w-32"><span className="sr-only">작업</span></TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody data-reveal={rows === null ? undefined : ""}>
                    {rows === null ? <PendingTableRows columns={columnCount} {...(pendingRows === undefined ? {} : { rows: pendingRows })} last="action" /> : rows.map((row) =>
                    {
                        const id = getId(row);
                        const menu = actions.filter((action) => action.show?.(row) !== false);
                        const href = rowHref?.(row);

                        return (
                            <TableRow
                                key={id}
                                data-archived={muted?.(row) === true}
                                data-state={kept.has(id) ? "selected" : undefined}
                                className={`group/row data-[archived=true]:text-muted-foreground ${href === undefined ? "" : "cursor-pointer"}`.trim()}
                                {...(href === undefined ? {} : { onClick: () => router.push(href) })}
                            >
                                {selectable
                                    ? (
                                        <TableCell {...stop}>
                                            <Checkbox aria-label={`${rowName(row)} 선택`} checked={kept.has(id)} onCheckedChange={() => setSelected(toggleId(kept, id))} />
                                        </TableCell>
                                    )
                                    : null}
                                {displayId === undefined ? null : <TableCell {...stop}><IdCell id={displayId(row)} /></TableCell>}
                                {columns.map((column) => <TableCell key={column.id} className={column.className}>{column.cell(row)}</TableCell>)}
                                <TableCell {...stop} className="text-right">
                                    <span className="inline-flex items-center justify-end gap-1">
                                        {quickview === undefined
                                            ? null
                                            : (
                                                <Button type="button" variant="outline" size="xs" className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover/row:opacity-100" onClick={() => setQuick(id)}>
                                                    <Eye data-icon="inline-start" aria-hidden />빠른 보기
                                                </Button>
                                            )}
                                        {menu.length === 0
                                            ? null
                                            : (
                                                <DropdownMenu>
                                                    <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={`${rowName(row)} 더 보기`} />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                                                    <DropdownMenuContent align="end">
                                                        {menu.map((action) => (
                                                            <DropdownMenuItem key={action.id} variant={action.tone === "danger" ? "destructive" : "default"} onClick={() => start(action, [row])}>{action.label}</DropdownMenuItem>
                                                        ))}
                                                    </DropdownMenuContent>
                                                </DropdownMenu>
                                            )}
                                    </span>
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>

            <ActionBar
                count={kept.size}
                busy={busy}
                labels={{ selected: (count) => `${count}개 선택했어요`, clear: "선택 해제" }}
                onClear={() => setSelected(new Set())}
                actions={actions.filter((action) => action.bulk === true).map((action) =>
                {
                    const target = chosen.filter((row) => action.show?.(row) !== false);

                    return { id: action.id, label: action.label, ...(action.tone === undefined ? {} : { tone: action.tone }), disabled: target.length === 0, onPress: () => start(action, target) };
                })}
            />

            {quickview === undefined || rows === null
                ? null
                : <Quickview spec={quickview} rows={rows} activeId={quick} getId={getId} displayId={displayId ?? rowName} onChange={setQuick} />}

            <AlertDialog open={pending !== null} onOpenChange={(open) => { if (!open) { setPending(null); } }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{copy?.title}</AlertDialogTitle>
                        <AlertDialogDescription>{copy?.description}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        {/* ⚠ 오른쪽 버튼은 닫는 버튼이 아니라서 실행하면서 스스로 닫는다 */}
                        <AlertDialogAction variant={pending?.action.tone === "danger" ? "destructive" : "default"} onClick={() => { if (pending !== null) { void execute(pending.action, pending.rows); } }}>{copy?.action}</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
