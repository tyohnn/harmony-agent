"use client";

import { useLayoutEffect, useState, type CSSProperties, type RefObject } from "react";

import { caretPoint } from "@/lib/caret";

/**
 * `@` 후보 목록을 적는 `@` 의 자리에 세운다(2026-11-09). 채널 입력칸과 세션 입력칸이 함께 쓴다.
 *
 * ⚠ 자리는 감싼 상자(`frame`, `relative`) 안의 좌표이고, 목록이 상자의 오른쪽 끝을 넘지 않게 `width` 만큼 안으로 당긴다.
 * ⚠ 글이 바뀌면 `@` 가 선 줄이 바뀔 수 있어 그릴 때마다 다시 잰다. `at` 이 없으면(목록이 닫혔으면) 자리도 없다.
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
    }, [field, frame, at, text, width]);

    return anchor;
};

/** 목록을 둘 자리. 잰 자리가 있으면 그 줄 바로 위, 아직 없으면 상자 위 왼쪽이다 */
export const anchorPlacement = (anchor: MentionAnchor | undefined): { readonly className: string; readonly style?: CSSProperties } =>
    anchor === undefined
        ? { className: "bottom-full left-0 mb-1" }
        : { className: "", style: { left: anchor.left, top: anchor.top, transform: "translateY(calc(-100% - 0.25rem))" } };
