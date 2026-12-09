import { callOutcome, type AuditedApi } from "@os-playground/apps";
import { channelOfSpace, type NoticeSource } from "@os-playground/agents";

import { paths } from "./paths";

/**
 * 앱에게 더 준 것(9단계)을 화면에 적는 말. 앱이 한 일의 줄과 받은편지함의 보낸 이다.
 */
const CALLS: Readonly<Record<AuditedApi, string>> = {
    "memory.list": "메모리 목록 보기",
    "memory.read": "메모리 읽기",
    "memory.write": "메모리 쓰기",
    "drive.spaces": "드라이브 공간 보기",
    "drive.list": "드라이브 파일 목록 보기",
    "drive.read": "드라이브 파일 읽기",
    "drive.write": "드라이브에 저장",
    notify: "알림 보내기",
    schedule: "재실행 요청",
    "conversation.read": "대화 읽기",
    "widget.tool": "화면에서 도구 호출",
};

/** 앱이 한 일 한 줄의 이름. 화면의 도구는 도구 이름을 함께 적는다 */
export const callLabel = (api: AuditedApi, detail?: Readonly<Record<string, string>>): string =>
    api === "widget.tool" && detail?.tool !== undefined ? `${CALLS[api]} · ${detail.tool}` : CALLS[api];

const OUTCOMES = { allowed: "허용", denied: "거절", failed: "실패" } as const;

/** 앱이 한 일의 결과. 키가 틀렸거나 권한이 없으면 거절, 그 밖의 오류와 오류로 답한 화면의 도구는 실패다 */
export const outcomeLabel = (status: number, detail?: Readonly<Record<string, string>>): string =>
    detail?.outcome === "error" && status < 400 ? OUTCOMES.failed : OUTCOMES[callOutcome(status)];

/**
 * 알림 줄 아래에 서는 보낸 이. 앱은 앱의 이름, 에이전트는 그 고용한 에이전트의 이름이다(삭제한 고용한 에이전트면 「에이전트」).
 * 채널의 멘션은 제목이 이미 호출한 사람을 말하므로 비운다(화면 글 리뷰 2026-11-09)
 */
export const noticeFrom = (source: NoticeSource, deployments: Readonly<Record<string, string>>): string | undefined =>
{
    switch (source.type)
    {
        case "app_actor":
            return source.appName;
        case "session_actor":
            return deployments[source.instanceId] ?? "에이전트";
        case "memory_compiler":
            return "메모리 정리";
        case "channel_mention":
            return undefined;
        case "workflow_approval":
            return source.workflowName;
    }
};

/**
 * 알림이 온 자리의 링크. 채널의 멘션이면 그 메시지의 스레드 칸이다. 에이전트의 보고에 채널이 실려 있으면 그 채널(스레드에서 보고했으면 보고한 세션을 연 채로)이고, 없으면 링크가 없다.
 * ⚠ 링크는 커널이 세션에서 찾아 실은 칸으로만 짓는다. 알림의 글은 링크로 읽지 않는다.
 */
export const noticeLink = (source: NoticeSource): { readonly href: string; readonly label: string } | undefined =>
{
    if (source.type === "memory_compiler")
    {
        // ⚠ 메모리의 충돌은 팀 · 프로젝트면 그 채널로 잇는다. 선택는 채널의 「메모리」 탭에서 한다
        const channel = channelOfSpace(source.space);

        return channel === undefined ? undefined : { href: paths.channel(channel), label: "채널 보기" };
    }

    if (source.type === "channel_mention")
    {
        return { href: paths.channel(source.channel, source.messageId), label: "스레드 보기" };
    }

    if (source.type === "workflow_approval")
    {
        return { href: paths.channel(source.channel), label: "프로젝트 보기" };
    }

    if (source.type !== "session_actor" || source.channel === undefined)
    {
        return undefined;
    }

    // ⚠ 스레드에서 보고한 세션이면 그 세션을 「세션」 탭에 연다(2026-12-09). 뿌리 메시지를 거쳐 찾지 않는다
    return source.threadId === undefined
        ? { href: paths.channel(source.channel), label: "채널 보기" }
        : { href: paths.project(source.channel.projectId, { session: source.sessionId }), label: "스레드 보기" };
};

/** 「11월 5일 오전 9:00」. 앱이 한 일과 알림의 때다 */
export const wallTimeOf = (iso: string): string =>
    new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
