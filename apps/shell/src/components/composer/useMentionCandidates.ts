"use client";

import { useEffect, useState } from "react";

import { listMentionCandidates, type MentionCandidate } from "@/lib/mentions";

/** 입력칸의 `@` 후보. `enabled` 일 때 한 번 읽는다. 끄면 `undefined` 라 입력칸이 `@` 를 찾지 않는다 */
export const useMentionCandidates = (enabled: boolean): ReadonlyArray<MentionCandidate> | undefined =>
{
    const [candidates, setCandidates] = useState<ReadonlyArray<MentionCandidate>>([]);

    useEffect(() =>
    {
        let cancelled = false;

        if (enabled)
        {
            void listMentionCandidates().then((found) =>
            {
                if (!cancelled)
                {
                    setCandidates(found);
                }
            });
        }

        return () =>
        {
            cancelled = true;
        };
    }, [enabled]);

    return enabled ? candidates : undefined;
};
