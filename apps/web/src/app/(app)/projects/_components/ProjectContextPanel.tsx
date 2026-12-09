"use client";

import { PurposeField } from "@/components/channel/PurposeField";
import { RulesField } from "@/components/channel/RulesField";
import { ProjectDrivePanel } from "@/components/project/ProjectDrivePanel";
import { PendingLines } from "@/components/screen/Pending";

import type { ChannelView } from "../../_lib/loadChannel";
import type { ProjectContextValues } from "../_lib/loadProjectTab";

/**
 * 프로젝트 화면 오른쪽 「컨텍스트」 탭(2026-12-09). 걷은 「드라이브」 탭과 「설정」 탭의 목적 · 규칙을 묶었다. 클로드 데스크톱 앱 Code 탭의 「컨텍스트」를 따라
 * 맨 위에 지침(목적 · 규칙), 그 아래 프로젝트 공간의 파일과 메모리(`ProjectDrivePanel`)가 선다.
 * 프로젝트의 트리거는 「예정됨」 탭(`ProjectScheduledPanel`), 커넥터 · 스킬 켜기와 앱의 연결은 「앱」 탭에 있다.
 *
 * ⚠ 탭은 주소(`?tab=context`)에 있고, 목적 · 규칙은 서버가 탭을 열 때 읽어 넘긴다(`values`). 읽는 동안 그 칸만 기다리는 얼굴이다.
 *   파일 목록과 연 파일은 페이지가 채널과 함께 읽어(`view`) 기다리지 않는다.
 * ⚠ 칸은 저장된 목적 · 규칙을 키로 다시 선다. 둘 다 비어도 키가 겹치지 않게 칸마다 접두(`purpose:` · `rules:`)를 붙인다. 다시 열 때 지난 값이 먼저 서도, 서버가 새로 읽은 값이 오면 칸이 그 값으로 바뀐다.
 */
export function ProjectContextPanel({ projectId, view, values }: {
    readonly projectId: string;
    readonly view: ChannelView;
    readonly values: ProjectContextValues | undefined;
})
{
    return (
        <div className="flex min-h-full flex-col gap-6 pt-3">
            <section aria-label="지침" className="flex flex-col gap-5 px-4">
                {values === undefined
                    ? <PendingLines lines={3} />
                    : (
                        <>
                            <PurposeField key={`purpose:${values.purpose?.purpose ?? ""}`} kind="project" id={projectId} purpose={values.purpose} />
                            <RulesField key={`rules:${(values.rules?.rules ?? []).join("\n")}`} projectId={projectId} rules={values.rules} />
                        </>
                    )}
            </section>
            <section aria-label="드라이브" className="flex min-h-[28rem] flex-1 flex-col border-t border-border">
                <ProjectDrivePanel projectId={projectId} view={view} />
            </section>
        </div>
    );
}
