"use client";

import { useEffect, useState } from "react";

import { listMentionCandidates, type MentionCandidate } from "@/lib/mentions";

/** 입력칸의 `@` 후보. `enabled` 일 때 그 배포(주지 않으면 하모니)와의 DM 으로 읽는다. 끄면 `undefined` 라 입력칸이 `@` 를 찾지 않는다 */
export const useMentionCandidates = (enabled: boolean, instanceId?: string): ReadonlyArray<MentionCandidate> | undefined =>
{
    const [candidates, setCandidates] = useState<ReadonlyArray<MentionCandidate>>([]);

    useEffect(() =>
    {
        let cancelled = false;

        if (enabled)
        {
            void listMentionCandidates(instanceId).then((found) =>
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
    }, [enabled, instanceId]);

    return enabled ? candidates : undefined;
};
