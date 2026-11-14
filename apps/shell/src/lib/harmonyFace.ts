import { personName, type SessionStatus } from "@os-playground/session";

/**
 * 하모니 얼굴(두 물방울)의 규칙. 그리는 것은 `components/harmony/HarmonyFace` 가 하고, 여기는 상태 → 표정과 모양의 숫자만 둔다.
 *
 * ⚠ 하모니는 사람과 AI 의 조화다. 사람의 방울(구스베리, `--chart-3`)과 AI 의 방울(블루베리, `--chart-2`)이 맞닿아 있다가
 *    일을 끝내면 하나로 합쳐진다. 색은 loam 의 차트 토큰만 쓴다.
 * ⚠ 표정은 세션이 이미 아는 값에서 선택한다. 감정 태그 같은 모델의 출력은 아직 읽지 않는다.
 */
export type HarmonyMood = "idle" | "thinking" | "talking" | "waiting" | "done" | "failed";

/** 하모니의 첫 화면의 인사. 이름을 받았으면 그 사람을 호출하고, 받기 전이나 받지 못하면 이름 없이 인사한다 */
export const harmonyGreeting = (name: string | undefined): string =>
    name === undefined || name.trim() === "" ? "반가워요" : `${personName(name)}, 반가워요`;

/** 하모니의 첫 화면에서 입력칸 아래에 서는 예시 프롬프트. 누르면 입력칸에 담긴다 */
export const HARMONY_SUGGESTIONS: ReadonlyArray<string> = ["블로그 글 초안 써 줘", "회의록 정리해 줘", "경쟁사 소식 찾아 줘", "이번 주 할 일 정리해 줘"];

/** 하모니에게 보내는 입력칸의 안내 */
export const HARMONY_PLACEHOLDER = "하모니에게 말해 보세요";

/** 세션의 상태로 선택하는 표정. 끝난 턴(`finished`)은 쉼이다. 「끝남」은 방금 끝난 순간에만 호출하는 쪽이 넘긴다 */
export const moodOf = (status: SessionStatus | undefined, writing = false): HarmonyMood =>
{
    switch (status)
    {
        case "starting":
        case "running":
            return writing ? "talking" : "thinking";
        case "waiting":
            return "waiting";
        case "failed":
            return "failed";
        case "finished":
        case undefined:
            return "idle";
    }
};

/** 사이드바 하모니 줄의 표정. 승인을 기다리면 기다리는 얼굴, 턴이 실행되면 생각하는 얼굴, 아니면 쉬는 얼굴이다 */
export const sidebarMood = (direct: { readonly waiting: boolean; readonly busy: boolean }): HarmonyMood =>
    direct.waiting ? "waiting" : direct.busy ? "thinking" : "idle";

/** 얼굴의 숫자. 눈 뜸 · 시선 · 입꼬리 · 입 벌림 · 기울기 */
export interface Expression
{
    readonly eye: number;
    readonly lookX: number;
    readonly lookY: number;
    readonly curve: number;
    readonly open: number;
    readonly tilt: number;
}

/** 몸의 숫자. 두 방울 사이(0 이면 하나) · 출렁임의 크기 · 빠르기 · 처짐 */
export interface Body
{
    readonly gap: number;
    readonly amp: number;
    readonly speed: number;
    readonly sag: number;
}

export const EXPRESSIONS: Readonly<Record<HarmonyMood, Expression>> = {
    idle: { eye: 1, lookX: 0, lookY: 0, curve: .35, open: 0, tilt: 0 },
    thinking: { eye: .8, lookX: .7, lookY: -.7, curve: 0, open: 0, tilt: -6 },
    talking: { eye: 1, lookX: 0, lookY: 0, curve: .4, open: .3, tilt: 0 },
    waiting: { eye: 1.15, lookX: -.3, lookY: -.2, curve: .1, open: 0, tilt: 8 },
    done: { eye: .3, lookX: 0, lookY: 0, curve: 1, open: .25, tilt: 0 },
    failed: { eye: .75, lookX: 0, lookY: .5, curve: -.75, open: 0, tilt: -4 },
};

export const BODIES: Readonly<Record<HarmonyMood, Body>> = {
    idle: { gap: 13, amp: .07, speed: .9, sag: 0 },
    thinking: { gap: 14, amp: .07, speed: 2.2, sag: 0 },
    talking: { gap: 10, amp: .09, speed: 2.8, sag: 0 },
    waiting: { gap: 17, amp: .07, speed: .9, sag: 0 },
    done: { gap: 0, amp: .11, speed: 2, sag: 0 },
    failed: { gap: 20, amp: .05, speed: .35, sag: 1 },
};

type Point = readonly [number, number];

/** 점들을 Catmull-Rom 으로 매끄럽게 잇는 닫힌 곡선 */
export const closedCurve = (points: ReadonlyArray<Point>): string =>
{
    const at = (index: number): Point => points[((index % points.length) + points.length) % points.length] ?? [0, 0];
    const first = at(0);
    let d = `M${first[0].toFixed(2)} ${first[1].toFixed(2)}`;

    for (let i = 0; i < points.length; i += 1)
    {
        const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
        const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];

        d += ` C${(c1[0] ?? 0).toFixed(2)} ${(c1[1] ?? 0).toFixed(2)} ${(c2[0] ?? 0).toFixed(2)} ${(c2[1] ?? 0).toFixed(2)} ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`;
    }

    return `${d} Z`;
};

/** 출렁이는 방울 하나의 테두리. 점마다의 반지름을 서로 다른 물결 둘로 흔들고, 처지면 옆으로 퍼지고 납작해진다. `time` 이 0 이면 흔들림의 첫 모양이다 */
export const droplet = (center: Point, radius: number, body: Pick<Body, "amp" | "sag">, time: number, phase: number): string =>
{
    const count = 10;
    const points: Array<Point> = [];

    for (let i = 0; i < count; i += 1)
    {
        const angle = (i / count) * Math.PI * 2;
        const wave = Math.sin(time * 2 + i * 1.7 + phase) + .55 * Math.sin(time * 3.4 + i * 2.9 + phase * 2);
        const r = radius * (1 + body.amp * wave);

        points.push([center[0] + Math.cos(angle) * r * (1 + body.sag * .1), center[1] + Math.sin(angle) * r * (1 - body.sag * .18)]);
    }

    return closedCurve(points);
};

/** 두 방울이 가까울수록 조금씩 커져, 합쳐진 방울이 둘을 더한 크기에 가깝다 */
export const dropletRadius = (gap: number): number => 24 + (13 - Math.min(13, Math.max(0, gap))) * .35;

/** 지금 숫자에서 목표 숫자로 한 걸음 옮긴다. 움직임 줄이기면 곧바로 목표다 */
export const step = <K extends string>(from: Readonly<Record<K, number>>, to: Readonly<Record<K, number>>, reduced: boolean, rate = .18): Readonly<Record<K, number>> =>
{
    if (reduced)
    {
        return to;
    }

    const next: Record<K, number> = { ...to };

    for (const key of Object.keys(to) as Array<K>)
    {
        next[key] = from[key] + (to[key] - from[key]) * rate;
    }

    return next;
};
