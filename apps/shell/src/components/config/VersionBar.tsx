"use client";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";

import { monthDay } from "@/lib/format";

/**
 * Console 의 구성 머리 줄. 왼쪽에 「버전: N 최신 ▾」, 오른쪽에 「렌더링됨 | 원본」이 선다(에이전트 상세 · 템플릿 상세).
 *
 * ⚠ 버전은 새것이 위다. 지금 버전을 선택하면 「최신」 배지가 함께 선다.
 * ⚠ 만든 날(`createdAt`, 버전 → ISO 시각)을 주면 목록의 줄마다 「2 최신 · 11월 8일에 만듦」으로 적는다. 주지 않으면 번호만 적는다.
 */
export type ConfigView = "rendered" | "raw";

/** 버전 목록의 한 줄 */
export const versionLabel = (version: number, latest: number, createdAt: string | undefined): string =>
    [String(version) + (version === latest ? " 최신" : ""), ...(createdAt === undefined || Number.isNaN(new Date(createdAt).getTime()) ? [] : [`${monthDay(createdAt)}에 만듦`])].join(" · ");

export function VersionBar({ versions, version, latest, view, createdAt, onVersion, onView }: {
    readonly versions: ReadonlyArray<number>;
    readonly version: number;
    readonly latest: number;
    readonly view: ConfigView;
    readonly createdAt?: Readonly<Record<number, string>>;
    readonly onVersion: (version: number) => void;
    readonly onView: (view: ConfigView) => void;
})
{
    return (
        <div className="flex flex-wrap items-center gap-3 py-4">
            <label className="flex items-center gap-2 text-[length:var(--ui-text-sm)] text-muted-foreground">
                버전
                <NativeSelect aria-label="버전" value={String(version)} onChange={(event) => onVersion(Number(event.target.value))}>
                    {[...versions].sort((left, right) => right - left).map((item) => <NativeSelectOption key={item} value={String(item)}>{createdAt === undefined ? String(item) : versionLabel(item, latest, createdAt[item])}</NativeSelectOption>)}
                </NativeSelect>
            </label>
            {version === latest ? <Badge variant="outline">최신</Badge> : null}
            <div role="group" aria-label="보기" className="ml-auto flex rounded-md bg-muted p-0.5">
                <Button type="button" size="sm" variant={view === "rendered" ? "secondary" : "ghost"} aria-pressed={view === "rendered"} onClick={() => onView("rendered")}>렌더링됨</Button>
                <Button type="button" size="sm" variant={view === "raw" ? "secondary" : "ghost"} aria-pressed={view === "raw"} onClick={() => onView("raw")}>원본</Button>
            </div>
        </div>
    );
}
