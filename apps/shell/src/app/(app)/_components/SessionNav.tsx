"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Option, Schema } from "effect";

import { ChatNav, type ChatThreadGroup } from "@os-playground/blocks/chat-shell";

import { paths, sessionIdOf } from "@/lib/paths";

/**
 * 사이드바. 새 세션 한 줄 아래에 지난 세션이 늦게 연 것부터 선다.
 *
 * ⚠ **주소가 바뀔 때마다 목록을 다시 읽는다.** 새 세션을 열면 그 세션의 화면으로 옮겨 가므로, 그때 다시 읽으면 방금 연 세션이 목록에 선다.
 * ⚠ `usePathname()` 은 이 조각 안에서만 부른다. 셸이 이 조각을 `<Suspense>` 로 감싼다(`AppShell` 의 `nav`).
 * ⚠ 링크 요소는 여기(클라이언트)에서 만든다. 서버가 만든 `<Link />` 를 넘기면 화면이 떨어진다.
 */
const Summaries = Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String, startedAt: Schema.String }));

const LABELS = { newThread: "새 세션" };

export function SessionNav()
{
    const pathname = usePathname();
    const [threads, setThreads] = useState<ReadonlyArray<ChatThreadGroup>>([]);

    useEffect(() =>
    {
        let current = true;

        void fetch(paths.sessionsApi())
            .then(async (response) => Schema.decodeUnknownOption(Summaries)(await response.json()))
            .then((summaries) =>
            {
                if (!current || Option.isNone(summaries) || summaries.value.length === 0)
                {
                    return;
                }

                setThreads([{
                    label: "지난 세션",
                    threads: summaries.value.map((summary) => ({ id: summary.id, title: summary.title, render: <Link href={paths.session(summary.id)} /> })),
                }]);
            })
            .catch(() => undefined);

        return () =>
        {
            current = false;
        };
    }, [pathname]);

    const activeThreadId = sessionIdOf(pathname);

    return (
        <ChatNav
            groups={[]}
            threads={threads}
            newThread={<Link href={paths.sessions()} />}
            labels={LABELS}
            {...(activeThreadId === undefined ? {} : { activeThreadId })}
        />
    );
}
