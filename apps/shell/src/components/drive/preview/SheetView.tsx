"use client";

import { useState } from "react";

import { Tabs, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";

import { columnName, MAX_COLS, MAX_ROWS, type Sheet } from "./xlsx";

/**
 * XLSX 의 시트를 표로 그린다. 시트가 둘 이상이면 위에 시트 탭이 선다. 머리 줄은 칸 글자(A · B …), 왼쪽은 줄 번호다.
 */
export function SheetView({ sheets }: { readonly sheets: ReadonlyArray<Sheet> })
{
    const [chosen, setChosen] = useState(0);
    const sheet = sheets[chosen] ?? sheets[0];

    if (sheet === undefined)
    {
        return <p className="p-4 text-muted-foreground">빈 통합 문서예요.</p>;
    }

    const width = Math.max(1, ...sheet.rows.map((row) => row.length));

    return (
        <div className="flex h-full min-h-0 flex-col">
            {sheets.length > 1
                ? (
                    <Tabs value={chosen} onValueChange={(value) => setChosen(Number(value))} className="shrink-0 px-3 pt-2">
                        <TabsList variant="line">
                            {sheets.map((one, index) => <TabsTrigger key={`${index}-${one.name}`} value={index}>{one.name}</TabsTrigger>)}
                        </TabsList>
                    </Tabs>
                )
                : null}
            <div className="min-h-0 flex-1 overflow-auto">
                <table aria-label={sheet.name} className="border-separate border-spacing-0 text-[length:var(--ui-text-sm)]">
                    <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
                        <tr>
                            <th className="sticky left-0 z-20 min-w-10 border-r border-b border-border bg-muted" />
                            {Array.from({ length: width }, (_, index) => <th key={index} scope="col" className="min-w-20 border-r border-b border-border px-2 py-1 font-normal">{columnName(index)}</th>)}
                        </tr>
                    </thead>
                    <tbody>
                        {sheet.rows.map((row, at) => (
                            <tr key={at}>
                                <th scope="row" className="sticky left-0 border-r border-b border-border bg-muted px-2 py-1 text-right font-normal text-muted-foreground">{at + 1}</th>
                                {Array.from({ length: width }, (_, index) => <td key={index} className="max-w-80 truncate border-r border-b border-border px-2 py-1 whitespace-pre">{row[index] ?? ""}</td>)}
                            </tr>
                        ))}
                    </tbody>
                </table>
                {sheet.truncated ? <p role="status" className="p-3 text-[length:var(--ui-text-sm)] text-muted-foreground">앞의 {MAX_ROWS}줄 · {MAX_COLS}칸만 보여요. 전체는 받아서 열어 주세요.</p> : null}
            </div>
        </div>
    );
}
