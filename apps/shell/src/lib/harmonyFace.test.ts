import { describe, expect, it } from "vitest";

import { BODIES, closedCurve, droplet, dropletRadius, harmonyGreeting, moodOf, sidebarMood, step } from "./harmonyFace";

describe("하모니의 표정", () =>
{
    it("실행되는 세션은 생각하는 얼굴이고, 답을 쓰는 동안에는 말하는 얼굴이다", () =>
    {
        expect(moodOf("running")).toBe("thinking");
        expect(moodOf("starting")).toBe("thinking");
        expect(moodOf("running", true)).toBe("talking");
    });

    it("승인을 기다리면 기다리는 얼굴, 실패하면 시무룩한 얼굴이다", () =>
    {
        expect(moodOf("waiting")).toBe("waiting");
        expect(moodOf("failed")).toBe("failed");
    });

    it("끝난 턴과 세션이 없는 경우는 쉬는 얼굴이다 — 「끝남」은 방금 끝난 순간에만 호출하는 쪽이 넘긴다", () =>
    {
        expect(moodOf("finished")).toBe("idle");
        expect(moodOf(undefined)).toBe("idle");
    });
});

describe("하모니의 첫 화면", () =>
{
    it("이름을 받았으면 그 사람을 「{이름} 님」으로 호출하고, 받기 전이나 빈 이름이면 이름 없이 인사한다", () =>
    {
        expect(harmonyGreeting("김지수")).toBe("김지수 님, 반가워요");
        expect(harmonyGreeting(undefined)).toBe("반가워요");
        expect(harmonyGreeting("  ")).toBe("반가워요");
    });
});

describe("사이드바 하모니 줄의 표정", () =>
{
    it("하모니와의 DM 이 승인을 기다리면 기다리는 얼굴이 먼저이고, 턴이 실행되면 생각하는 얼굴, 아니면 쉬는 얼굴이다", () =>
    {
        expect(sidebarMood({ waiting: true, busy: true })).toBe("waiting");
        expect(sidebarMood({ waiting: false, busy: true })).toBe("thinking");
        expect(sidebarMood({ waiting: false, busy: false })).toBe("idle");
    });
});

describe("두 물방울", () =>
{
    it("끝나면 두 방울 사이가 0 이 되어 하나로 합쳐지고, 실패하면 가장 멀어지며 처진다", () =>
    {
        expect(BODIES.done.gap).toBe(0);
        expect(Math.max(...Object.values(BODIES).map((body) => body.gap))).toBe(BODIES.failed.gap);
        expect(BODIES.failed.sag).toBe(1);
    });

    it("두 방울이 가까울수록 커지고, 사이가 넓으면 기본 크기다", () =>
    {
        expect(dropletRadius(0)).toBeGreaterThan(dropletRadius(13));
        expect(dropletRadius(20)).toBe(24);
        expect(dropletRadius(-5)).toBe(dropletRadius(0));
    });

    it("방울의 테두리는 닫힌 곡선이고, 같은 때 같은 결이면 같은 모양이다", () =>
    {
        const shape = droplet([50, 56], 24, BODIES.idle, 1.5, 0);

        expect(shape.startsWith("M")).toBe(true);
        expect(shape.endsWith("Z")).toBe(true);
        expect(droplet([50, 56], 24, BODIES.idle, 1.5, 0)).toBe(shape);
        expect(droplet([50, 56], 24, BODIES.idle, 1.5, 2.1)).not.toBe(shape);
    });

    it("곡선은 점마다 마디 하나를 그려 첫 점으로 돌아온다", () =>
    {
        const d = closedCurve([[0, 0], [10, 0], [10, 10], [0, 10]]);

        expect(d.match(/C/g)).toHaveLength(4);
        expect(d).toMatch(/0\.00 0\.00 Z$/);
    });
});

describe("숫자 옮기기", () =>
{
    it("한 걸음은 목표 쪽으로 일부만 옮기고, 움직임 줄이기면 곧바로 목표다", () =>
    {
        expect(step({ gap: 0 }, { gap: 10 }, false).gap).toBeCloseTo(1.8);
        expect(step({ gap: 0 }, { gap: 10 }, true).gap).toBe(10);
    });
});
