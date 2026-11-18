"use client";

import { PurposeField } from "@/components/channel/PurposeField";
import { RulesField } from "@/components/channel/RulesField";
import { PendingLines } from "@/components/screen/Pending";

import type { ProjectSettingsValues } from "../_lib/loadProjectTab";

import { TriggersField } from "./TriggersField";

/**
 * 프로젝트 화면 오른쪽 「설정」 탭(2026-11-18, 걷은 「프로젝트 설정」 창의 자리). 목적 · 규칙 · 프로젝트의 트리거(스케줄러 · 웹훅 · 앱 이벤트)를 사이드 패널 안에서 고친다.
 * 커넥터 · 스킬 켜기와 앱의 연결은 「앱」 탭에 있다.
 *
 * ⚠ 탭은 주소(`?tab=settings`)에 있고, 목적 · 규칙 · 트리거는 서버가 탭을 열 때 읽어 넘긴다(`values`). 읽는 동안은 기다리는 얼굴이다.
 * ⚠ 칸은 저장된 목적 · 규칙을 키로 다시 선다. 다시 열 때 지난 값이 먼저 서도, 서버가 새로 읽은 값이 오면 칸이 그 값으로 바뀐다.
 */
export function ProjectSettingsPanel({ projectId, values }: {
    readonly projectId: string;
    readonly values: ProjectSettingsValues | undefined;
})
{
    return (
        <div className="flex flex-col gap-5 px-4 py-3">
            {values === undefined
                ? <PendingLines lines={4} />
                : (
                    <>
                        <PurposeField key={values.purpose?.purpose ?? ""} kind="project" id={projectId} purpose={values.purpose} />
                        <RulesField key={(values.rules?.rules ?? []).join("\n")} projectId={projectId} rules={values.rules} />
                        <TriggersField triggers={values.triggers} />
                    </>
                )}
        </div>
    );
}
