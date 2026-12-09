import type { AnchorRect } from "@os-playground/apps";

/**
 * 댓글 칸이 설 자리(2026-11-09, 2a). 선택한 자리 바로 아래에 세우고, 층 밖으로 넘치면 위로 올리며, 옆으로도 층 안에 둔다.
 *
 * ⚠ 좌표는 화면이 선 칸(`StageFrameArea`) 안의 px 다. 화면이 알린 사각형도 그 칸 안의 좌표다(화면의 iframe 이 칸을 채운다).
 */
export interface Size
{
    readonly width: number;
    readonly height: number;
}

const GAP = 8;

export const popoverAt = (anchor: AnchorRect, area: Size, size: Size): { readonly left: number; readonly top: number } =>
{
    const below = anchor.top + anchor.height + GAP;
    const above = anchor.top - GAP - size.height;
    const top = below + size.height <= area.height || above < GAP ? below : above;
    const left = Math.min(Math.max(anchor.left, GAP), Math.max(GAP, area.width - size.width - GAP));

    return { left, top: Math.max(GAP, Math.min(top, Math.max(GAP, area.height - size.height - GAP))) };
};
