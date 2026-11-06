"use client";

import { useEffect, useState } from "react";

import { PURPOSE_LIMIT, type Template } from "@os-playground/collab";
import { TagInput } from "@os-playground/blocks/tag-input";
import { Textarea } from "@os-playground/ui/components/textarea";

import { ConfigField, ConfigSection } from "@/components/config/ConfigSection";

import { FileListEditor, ScheduleRows } from "./TemplateParts";

/**
 * 템플릿 › 일정과 공간 틀. 일정 탭은 팀 일정(팀원의 배포를 그 시각에 깨우고 말을 보낸다), 공간 틀 탭은 팀 공간의 틀 파일과 프로젝트
 * 템플릿(목적 · 폴더 · 파일 · 첫 말 · 일정)이다.
 *
 * ⚠ 팀원 하나에 팀 일정은 하나다. 첫 말이 있는 팀원에게 일정을 더하면 그 첫 말이 일정의 말이 된다(둘을 함께 두지 않는다).
 * ⚠ 프로젝트 템플릿의 일정은 아직 걸리지 않는다. 템플릿을 넣어 연 프로젝트는 걸어야 할 일정을 돌려받기만 한다(결정 노트의 열린 것).
 */
const DEFAULT_CRON = "0 9 * * 1";
const DEFAULT_TIMEZONE = "Asia/Seoul";

const useNow = (): number =>
{
    const [now, setNow] = useState(0);

    useEffect(() => setNow(Date.now()), []);

    return now;
};

export function TemplateScheduleTab({ shown, readOnly, onChange }: { readonly shown: Template; readonly readOnly: boolean; readonly onChange: (next: Template) => void })
{
    const now = useNow();
    const add = (): void =>
    {
        const taken = new Set(shown.schedules.map((schedule) => schedule.member));
        const member = shown.members.find((candidate) => !taken.has(candidate.key)) ?? shown.members[0];

        if (member === undefined)
        {
            return;
        }

        const { initialMessage, ...rest } = member;

        onChange({
            ...shown,
            members: shown.members.map((other) => (other.key === member.key ? rest : other)),
            schedules: [...shown.schedules, { member: member.key, expression: DEFAULT_CRON, timezone: DEFAULT_TIMEZONE, message: initialMessage ?? "" }],
        });
    };

    return (
        <ConfigSection title="팀 일정" optional description="팀원의 배포를 이 시각에 깨우고 말을 보내요. 팀원 하나에 일정 하나예요.">
            <ScheduleRows schedules={shown.schedules} members={shown.members} readOnly={readOnly} now={now} addLabel="일정 더하기" onAdd={add} onChange={(schedules) => onChange({ ...shown, schedules })} />
        </ConfigSection>
    );
}

export function TemplateSpaceTab({ shown, readOnly, onChange }: { readonly shown: Template; readonly readOnly: boolean; readonly onChange: (next: Template) => void })
{
    const now = useNow();
    const project = shown.project;
    const setProject = (next: Partial<Template["project"]>): void => onChange({ ...shown, project: { ...project, ...next } });

    return (
        <>
            <ConfigSection title="팀 공간의 틀" optional description="넣으면 새 팀 공간에 이 파일들이 첫 판으로 서요. {{이름}} 자리에는 채운 값이 들어가요.">
                <FileListEditor label="팀 공간의 틀" files={shown.space} readOnly={readOnly} onChange={(space) => onChange({ ...shown, space })} />
            </ConfigSection>
            <ConfigSection title="프로젝트 템플릿" optional description="이 템플릿으로 만든 팀이 새 프로젝트를 열 때 생길 목적 · 폴더 · 파일 · 첫 말이에요.">
                <ConfigField label="목적" optional><Textarea rows={2} maxLength={PURPOSE_LIMIT} value={project.purpose ?? ""} onChange={(event) => setProject({ purpose: event.target.value })} /></ConfigField>
                <div className="flex flex-col gap-1.5">
                    <span className="font-medium">폴더</span>
                    <TagInput label="폴더" placeholder="적고 Enter" value={project.folders} disabled={readOnly} onValueChange={(folders) => setProject({ folders })} />
                </div>
                <div className="flex flex-col gap-1.5">
                    <span className="font-medium">파일</span>
                    <FileListEditor label="프로젝트 파일" files={project.files} readOnly={readOnly} onChange={(files) => setProject({ files })} />
                </div>
                <ConfigField label="첫 말" optional><Textarea rows={2} value={project.firstMessage ?? ""} onChange={(event) => setProject({ firstMessage: event.target.value })} /></ConfigField>
                <div className="flex flex-col gap-3">
                    <span className="font-medium">일정 <span className="font-normal text-muted-foreground">(선택 사항)</span></span>
                    <ScheduleRows
                        schedules={project.schedules}
                        members={shown.members}
                        readOnly={readOnly}
                        now={now}
                        addLabel="프로젝트 일정 더하기"
                        onAdd={() => setProject({ schedules: [...project.schedules, { member: shown.members[0]?.key ?? "", expression: DEFAULT_CRON, timezone: DEFAULT_TIMEZONE, message: "" }] })}
                        onChange={(schedules) => setProject({ schedules })}
                    />
                </div>
            </ConfigSection>
        </>
    );
}
