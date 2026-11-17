/**
 * 대화 안의 앱 화면을 무대의 층에 세우는 계산(2026-11-11). 대화에는 높이를 잡은 빈 영역만 두고, 화면은 항상 층에 서서 그 영역의
 * 사각형 위로 스크롤을 따라 옮겨진다. 그래서 대화 · 사이드 패널 · 크게 보기 · 작은 패널 사이를 오가도 iframe 이 다시 로드되지 않는다.
 *
 * ⚠ 층의 화면은 두 겹이다. 바깥(가두는 칸)은 대화의 스크롤러가 보이는 사각형에 서서 넘친 부분을 잘라 내는 스크롤 칸이고, 안(화면)은 그 칸
 *    안에서 빈 영역의 위치에 선다. 가두는 칸은 같은 높이(`SCROLL_REST`)까지 굴려 둔다. 휠 · `scrollIntoView` 가 그 칸을 굴리면 굴러간 만큼을 프레임마다
 *    대화의 스크롤러에 넘기고, 칸이 멈추면 원래 위치로 되돌린다(`shouldRecenter`). 굴러가는 도중에 실행하면 브라우저의 부드러운 스크롤이 끊긴다.
 * ⚠ 사각형은 모두 뷰포트(viewport)의 좌표로 받는다. 가두는 칸은 층의 왼쪽 위에서, 화면은 가두는 칸의 왼쪽 위에서 측정한 값으로 돌려준다.
 */
export interface Box
{
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

/** 가두는 칸을 굴려 두는 높이(px). 위아래 어느 쪽으로 굴려도 끝에 연결할 수 없을 만큼 둔다 */
export const SCROLL_REST = 10_000;

/** 층 안에서 가두는 칸과 그 안의 화면이 설 위치 */
export interface InlinePlacement
{
    /** 가두는 칸. 층의 왼쪽 위에서 측정한다. 보일 부분이 없으면 크기가 0 이다 */
    readonly clip: Box;
    /** 가두는 칸의 내용 안에서 화면의 왼쪽 위. 위는 칸이 지금 굴러 있는 높이를 더한 값이다 */
    readonly left: number;
    readonly top: number;
    readonly width: number;
}

/** 두 사각형이 겹친 부분. 겹치지 않으면 `undefined` */
export const intersect = (a: Box, b: Box): Box | undefined =>
{
    const left = Math.max(a.left, b.left);
    const top = Math.max(a.top, b.top);
    const right = Math.min(a.left + a.width, b.left + b.width);
    const bottom = Math.min(a.top + a.height, b.top + b.height);

    return right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : undefined;
};

/**
 * 빈 영역(`slot`) 위에 설 화면의 위치. `clips` 는 화면을 가두는 사각형들(대화의 스크롤러가 보이는 부분)이고, 층(`origin`) 밖도 잘라 낸다.
 * 빈 영역이 보이지 않으면(`visible`) 가두는 칸의 크기를 0 으로 둬 화면을 모두 가린다. 가린 화면은 누름도 받지 않는다.
 * `scrollTop` 은 가두는 칸이 지금 굴러 있는 높이다. 칸이 굴러가는 도중에도 화면이 빈 영역 위에 선다.
 */
export const inlinePlacement = (slot: Box, clips: ReadonlyArray<Box>, origin: Box, visible: boolean, scrollTop: number): InlinePlacement =>
{
    const window = visible ? clips.reduce<Box | undefined>((shown, clip) => (shown === undefined ? undefined : intersect(shown, clip)), origin) : undefined;

    if (window === undefined)
    {
        return { clip: { left: slot.left - origin.left, top: slot.top - origin.top, width: 0, height: 0 }, left: 0, top: scrollTop, width: slot.width };
    }

    return {
        clip: { left: window.left - origin.left, top: window.top - origin.top, width: window.width, height: window.height },
        left: slot.left - window.left,
        top: scrollTop + slot.top - window.top,
        width: slot.width,
    };
};

/** 칸이 이만큼의 프레임 동안 굴러가지 않으면 멈춘 것으로 본다 */
export const IDLE_FRAMES = 8;

/**
 * 가두는 칸을 원래 위치(`SCROLL_REST`)로 되돌릴 때인가. 칸이 멈췄거나(`idleFrames`), 끝에 가까워 더 굴리지 못할 때다.
 *
 * ⚠ 굴러가는 도중에는 실행하지 않는다. 스크롤 위치를 고치면 브라우저가 휠의 부드러운 스크롤을 멈춰 대화가 덜 굴러간다.
 */
export const shouldRecenter = (scrollTop: number, idleFrames: number): boolean =>
    scrollTop !== SCROLL_REST && (idleFrames >= IDLE_FRAMES || Math.abs(scrollTop - SCROLL_REST) > SCROLL_REST / 2);
