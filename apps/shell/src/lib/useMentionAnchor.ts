"use client";

import { useLayoutEffect, useState, type RefObject } from "react";

import { caretPoint } from "@/lib/caret";

/**
 * `@` 후보 목록(블록 `MentionPopover`)을 적는 `@` 의 위치에 세운다(2026-11-09). 채널 입력칸과 세션 입력칸이 함께 쓴다.
 *
 * ⚠ 위치는 감싼 상자(`frame`, `relative`) 안의 좌표이고, 목록이 상자의 오른쪽 끝을 넘지 않게 `width` 만큼 안으로 당긴다.
 * ⚠ 텍스트가 바뀌면 `@` 가 선 줄이 바뀔 수 있어 그릴 때마다 다시 측정한다. `at` 이 없으면(목록이 닫혔으면) 위치도 없다.
 */
export interface MentionAnchor
{
    readonly left: number;
    readonly top: number;
}

export const useMentionAnchor = (field: RefObject<HTMLTextAreaElement | null>, frame: RefObject<HTMLElement | null>, at: number | undefined, text: string, width: number): MentionAnchor | undefined =>
{
    const [anchor, setAnchor] = useState<MentionAnchor | undefined>(undefined);

    useLayoutEffect(() =>
    {
        const node = field.current;
        const outer = frame.current;

        if (at === undefined || node === null || outer === null)
        {
            setAnchor(undefined);

            return;
        }

        const point = caretPoint(node, at);

        setAnchor({ left: Math.max(0, Math.min(node.offsetLeft + point.left, outer.clientWidth - width)), top: node.offsetTop + point.top });
        // ⚠ ref 객체는 그리는 동안 바뀌지 않아 의존에 넣지 않는다
    }, [at, text, width]);

    return anchor;
};
