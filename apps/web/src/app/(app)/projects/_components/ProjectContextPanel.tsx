"use client";

import { PurposeField } from "@/components/channel/PurposeField";
import { RulesField } from "@/components/channel/RulesField";
import { ProjectDrivePanel } from "@/components/project/ProjectDrivePanel";
import { PendingLines } from "@/components/screen/Pending";

import type { ChannelView } from "../../_lib/loadChannel";
import type { ProjectContextValues } from "../_lib/loadProjectTab";

import { TriggersField } from "./TriggersField";

/**
 * 프로젝트 화면 오른쪽 「컨텍스트」 탭(2026-12-09). 걷은 「드라이브」 · 「설정」 탭을 하나로 묶었다. 클로드 데스크톱 앱 Code 탭의 「컨텍스트」를 따라
 * 맨 위에 지침(목적 · 규칙), 그 아래 프로젝트 공간의 파일과 메모리(`ProjectDrivePanel`), 맨 아래 프로젝트의 트리거(스케줄러 · 웹훅 · 앱 이벤트)가 선다.
 * 커넥터 · 스킬 켜기와 앱의 연결은 「앱」 탭에 있다.
 *
 * ⚠ 탭은 주소(`?tab=context`)에 있고, 목적 · 규칙 · 트리거는 서버가 탭을 열 때 읽어 넘긴다(`values`). 읽는 동안 그 칸만 기다리는 얼굴이다.
 *   파일 목록과 연 파일은 페이지가 채널과 함께 읽어(`view`) 기다리지 않는다.
 * ⚠ 칸은 저장된 목적 · 규칙을 키로 다시 선다. 다시 열 때 지난 값이 먼저 서도, 서버가 새로 읽은 값이 오면 칸이 그 값으로 바뀐다.
 */
export function ProjectContextPanel({ projectId, view, values }: {
    readonly projectId: string;
    readonly view: ChannelView;
    readonly values: ProjectContextValues | undefined;
})
{
    return (
        <div className="flex flex-col gap-6 py-3">
            <section aria-label="지침" className="flex flex-col gap-5 px-4">
                {values === undefined
                    ? <PendingLines lines={3} />
                    : (
                        <>
                            <PurposeField key={values.purpose?.purpose ?? ""} kind="project" id={projectId} purpose={values.purpose} />
                            <RulesField key={(values.rules?.rules ?? []).join("\n")} projectId={projectId} rules={values.rules} />
                        </>
                    )}
            </section>
            <section aria-label="드라이브" className="flex min-h-[28rem] flex-col border-y border-border">
                <ProjectDrivePanel projectId={projectId} view={view} />
            </section>
            <div className="px-4">
                {values === undefined ? <PendingLines lines={2} /> : <TriggersField triggers={values.triggers} />}
            </div>
        </div>
    );
}
