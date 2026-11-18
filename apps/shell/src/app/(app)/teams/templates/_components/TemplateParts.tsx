"use client";

import { useState, type ReactNode } from "react";

import type { SkeletonFile, Template, TemplateSchedule } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Textarea } from "@os-playground/ui/components/textarea";
import { FileText, Plus, Trash } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { ConfigField } from "@/components/config/ConfigSection";

import { nextRunAt, wallTime } from "../../../agents/_components/labels";

/**
 * 템플릿 상세의 탭들이 함께 쓰는 조각. 줄 하나를 담는 상자, 경로 목록과 글 편집기가 나란한 파일 편집기, 스케줄러 줄.
 *
 * ⚠ 지난 버전을 볼 때는 `readOnly` 로 칸을 모두 끈다. 상자 밖의 `fieldset disabled` 가 입력칸을 끄지만 더하기 · 제거 단추도 함께 숨긴다.
 */
export function RowCard({ title, onRemove, removeLabel, readOnly, children }: {
    readonly title: ReactNode;
    readonly onRemove: () => void;
    readonly removeLabel: string;
    readonly readOnly: boolean;
    readonly children: ReactNode;
})
{
    return (
        <div className="flex flex-col gap-3 rounded-md border border-border p-3">
            <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
                {readOnly ? null : <Button type="button" variant="ghost" size="icon-sm" aria-label={removeLabel} onClick={onRemove}><Trash aria-hidden /></Button>}
            </div>
            {children}
        </div>
    );
}

export function AddButton({ label, readOnly, onClick }: { readonly label: string; readonly readOnly: boolean; readonly onClick: () => void })
{
    return readOnly ? null : <Button type="button" variant="ghost" className="w-fit" onClick={onClick}><Plus data-icon="inline-start" aria-hidden />{label}</Button>;
}

/** 경로 목록(왼쪽)과 선택한 파일의 경로 · 글(오른쪽). 팀 공간 템플릿과 프로젝트 템플릿의 파일이 쓴다 */
export function FileListEditor({ label, files, readOnly, onChange }: {
    readonly label: string;
    readonly files: ReadonlyArray<SkeletonFile>;
    readonly readOnly: boolean;
    readonly onChange: (files: ReadonlyArray<SkeletonFile>) => void;
})
{
    const [picked, setPicked] = useState(0);
    const index = Math.min(picked, Math.max(files.length - 1, 0));
    const file = files[index];
    const update = (next: SkeletonFile): void => onChange(files.map((other, at) => (at === index ? next : other)));

    return (
        <div className="grid min-h-64 gap-3 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
            <div className="flex flex-col gap-1">
                <ul aria-label={label} className="flex flex-col gap-0.5">
                    {files.map((item, at) => (
                        <li key={at}>
                            <button
                                type="button"
                                aria-current={at === index}
                                onClick={() => setPicked(at)}
                                className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[length:var(--ui-text-sm)] hover:bg-muted", at === index ? "bg-muted font-medium" : "")}
                            >
                                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                                <span className="truncate">{item.path === "" ? "새 파일" : item.path}</span>
                            </button>
                        </li>
                    ))}
                </ul>
                {files.length === 0 ? <p className="px-2 py-1.5 text-[length:var(--ui-text-sm)] text-muted-foreground">파일이 없어요.</p> : null}
                <AddButton label="파일 추가" readOnly={readOnly} onClick={() => { onChange([...files, { path: "", content: "" }]); setPicked(files.length); }} />
            </div>
            {file === undefined
                ? null
                : (
                    <div className="flex min-w-0 flex-col gap-3" aria-label={`${label} · ${file.path}`} role="group">
                        <div className="flex items-end gap-2">
                            <div className="min-w-0 flex-1"><ConfigField label="경로"><Input className="font-mono" placeholder="예: 지침/톤.md" value={file.path} readOnly={readOnly} onChange={(event) => update({ ...file, path: event.target.value })} /></ConfigField></div>
                            {readOnly ? null : <Button type="button" variant="ghost" size="icon" aria-label={`${file.path === "" ? "새 파일" : file.path} 제거`} onClick={() => onChange(files.filter((_, at) => at !== index))}><Trash aria-hidden /></Button>}
                        </div>
                        <ConfigField label="내용"><Textarea rows={14} className="font-mono" value={file.content} readOnly={readOnly} onChange={(event) => update({ ...file, content: event.target.value })} /></ConfigField>
                    </div>
                )}
        </div>
    );
}

/** 스케줄러 줄. 팀원 · cron · 시간대 · 보낼 메시지와 다음 실행. 팀 일정과 프로젝트 템플릿의 일정이 쓴다 */
export function ScheduleRows({ schedules, members, readOnly, now, onChange, addLabel, onAdd }: {
    readonly schedules: ReadonlyArray<TemplateSchedule>;
    readonly members: Template["members"];
    readonly readOnly: boolean;
    readonly now: number;
    readonly onChange: (schedules: ReadonlyArray<TemplateSchedule>) => void;
    readonly addLabel: string;
    readonly onAdd: () => void;
})
{
    const roleOf = (key: string): string => members.find((member) => member.key === key)?.role ?? key;
    const update = (index: number, next: TemplateSchedule): void => onChange(schedules.map((other, at) => (at === index ? next : other)));

    return (
        <>
            {schedules.map((schedule, index) =>
            {
                const next = (() =>
                {
                    try
                    {
                        return nextRunAt({ expression: schedule.expression, timezone: schedule.timezone }, now);
                    }
                    catch
                    {
                        return undefined;
                    }
                })();

                return (
                    <RowCard key={index} title={roleOf(schedule.member)} removeLabel={`${roleOf(schedule.member)} 일정 제거`} readOnly={readOnly} onRemove={() => onChange(schedules.filter((_, at) => at !== index))}>
                        <div className="grid gap-3 sm:grid-cols-3">
                            <ConfigField label="팀원">
                                <NativeSelect className="w-full" value={schedule.member} onChange={(event) => update(index, { ...schedule, member: event.target.value })}>
                                    {members.map((member) => <NativeSelectOption key={member.key} value={member.key}>{member.role}</NativeSelectOption>)}
                                </NativeSelect>
                            </ConfigField>
                            <ConfigField label="cron"><Input className="font-mono" placeholder="예: 0 9 * * 1" value={schedule.expression} onChange={(event) => update(index, { ...schedule, expression: event.target.value })} /></ConfigField>
                            <ConfigField label="시간대"><Input className="font-mono" placeholder="예: Asia/Seoul" value={schedule.timezone} onChange={(event) => update(index, { ...schedule, timezone: event.target.value })} /></ConfigField>
                        </div>
                        <ConfigField label="보낼 메시지"><Textarea rows={2} value={schedule.message} onChange={(event) => update(index, { ...schedule, message: event.target.value })} /></ConfigField>
                        {next === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">다음 실행: {wallTime(next, schedule.timezone)}</p>}
                    </RowCard>
                );
            })}
            <AddButton label={addLabel} readOnly={readOnly} onClick={onAdd} />
        </>
    );
}
