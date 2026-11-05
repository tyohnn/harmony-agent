"use client";

import { useEffect, useState } from "react";

import { fetchMe } from "./meApi";

/**
 * 들어온 사람의 번호(12b). 승인 카드가 내가 시작한 차례인지 가린다(`approvals.ts`). 읽기 전과 읽지 못한 때는 `undefined` 다.
 *
 * ⚠ 화면마다 한 번 읽는다. 조직을 바꾸면 문서를 통째로 다시 읽으므로 사람이 바뀌는 일은 없다.
 */
export const useViewer = (): string | undefined =>
{
    const [viewer, setViewer] = useState<string | undefined>(undefined);

    useEffect(() =>
    {
        let current = true;

        void fetchMe().then((answer) =>
        {
            if (current && answer.kind === "ready")
            {
                setViewer(answer.me.user.id);
            }
        });

        return () =>
        {
            current = false;
        };
    }, []);

    return viewer;
};
