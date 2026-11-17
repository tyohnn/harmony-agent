import { nextMode } from "./bridge";
import type { DisplayMode } from "./widget";

/**
 * 앱 화면이 서는 위치. 사람이 보는 위치(`WidgetPlace`)와 앱에게 알리는 표시 방식(`DisplayMode`)을 나눈다.
 *
 * ⚠ **사이드 패널은 명세에 없는 호스트의 위치다.** MCP Apps · ChatGPT 의 표시 방식은 `inline` · `fullscreen` · `pip` 셋뿐이라, 사이드 패널은 앱에게
 *    `fullscreen` 으로 알린다. 사이드 패널도 주어진 칸을 채우고 안에서 스크롤하므로 앱이 기대하는 모양이 크게 보기와 같다.
 * ⚠ 그래서 사이드 패널은 화면이 `fullscreen` 을 받는다고 적었을 때만 선택할 수 있다. 사람의 버튼은 화면이 받는 방식만 세운다(MCP Apps 명세의 MUST NOT).
 * ⚠ 위치마다 화면 하나만 선다. 다른 화면이 그 위치를 달라고 하면 앞의 화면은 대화로 돌아간다.
 */
export type WidgetPlace = "inline" | "panel" | "fullscreen" | "pip";

/** 대화 밖의 위치. 무대의 층에 표시된다 */
export type AwayPlace = Exclude<WidgetPlace, "inline">;

/** 사람이 선택하는 위치의 턴. 버튼도 이 턴으로 선다 */
const MOVABLE: ReadonlyArray<AwayPlace> = ["panel", "fullscreen", "pip"];

export const displayModeOf = (place: WidgetPlace): DisplayMode => (place === "panel" ? "fullscreen" : place);

export interface PlaceOptions
{
    /** 이 무대에 사이드 패널이 있는가. 드라이브에서 연 화면은 사이드 패널이 없다 */
    readonly panel?: boolean;
}

/** 사람이 누르는 버튼으로 옮길 수 있는 위치. 화면이 받는다고 적은 방식으로 알릴 위치만 선택하고, 대화로 실행하기는 항상 따로 선다 */
export const switchPlaces = (accepted: ReadonlyArray<DisplayMode>, current: WidgetPlace, options: PlaceOptions = {}): ReadonlyArray<AwayPlace> =>
    MOVABLE.filter((place) => place !== current && (place !== "panel" || options.panel !== false) && accepted.includes(displayModeOf(place)));

/**
 * 화면이 요청한 표시 방식(`ui/request-display-mode`)으로 옮길 위치. 받지 않는다고 한 방식이면 지금 위치다.
 *
 * ⚠ 앱이 받는 값이 이미 그 방식이면 위치를 옮기지 않는다. 사이드 패널에 선 화면이 `fullscreen` 을 요청해도 사이드 패널에 남는다.
 */
export const nextPlace = (requested: DisplayMode, accepted: ReadonlyArray<DisplayMode>, current: WidgetPlace): WidgetPlace =>
{
    const mode = nextMode(requested, accepted, displayModeOf(current));

    return mode === displayModeOf(current) ? current : mode;
};

export interface PlaceSize
{
    readonly width?: number;
    readonly height: number;
}

/**
 * 화면에 알리는 칸의 크기(MCP Apps 의 `containerDimensions`). 사이드 패널은 너비와 높이가 정해진 칸이고, 나머지는 높이의 끝만 준다.
 *
 * ⚠ 크게 보기의 높이는 떠오른 입력칸만큼 비운 높이다. 무대가 층에서 측정한 값을 그대로 받는다.
 */
export const containerDimensionsOf = (place: WidgetPlace, size: PlaceSize): Readonly<Record<string, number>> =>
    place === "panel" && size.width !== undefined ? { width: size.width, height: size.height } : { maxHeight: size.height };

/** 화면 하나를 그 위치로 옮긴 새 Map. 그 위치에 있던 다른 화면은 대화로 돌아간다(Map 에서 빠진다). 대화(`inline`)는 적지 않는다 */
export const withPlace = (current: ReadonlyMap<string, WidgetPlace>, toolUseId: string, place: WidgetPlace): ReadonlyMap<string, WidgetPlace> =>
{
    const next = new Map([...current].filter(([key, value]) => key !== toolUseId && (place === "inline" || value !== place)));

    if (place !== "inline")
    {
        next.set(toolUseId, place);
    }

    return next;
};
