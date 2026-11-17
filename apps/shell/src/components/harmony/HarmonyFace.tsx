"use client";

import { useEffect, useId, useRef } from "react";

import { BODIES, droplet, dropletRadius, EXPRESSIONS, step, type Body, type Expression, type HarmonyMood } from "@/lib/harmonyFace";

/** 작은 얼굴이 한 프레임을 그리는 간격(초당 약 15프레임) */
const SMALL_FRAME_MS = 66;

/**
 * 하모니의 얼굴(두 물방울). 사람의 방울과 AI 의 방울이 맞닿아 출렁이고, 일을 끝내면 하나로 합쳐진다. 규칙은 `lib/harmonyFace.ts`.
 *
 * ⚠ 그림 파일 없이 SVG 를 코드로 그린다. 두 방울을 흐리게 한 뒤 알파를 세워 끈적하게 잇고(메타볼), 그 모양을 가면으로 써서 사람 → AI
 *    색(loam 의 `--chart-3` → `--chart-2`)을 칠한다.
 * ⚠ 매 프레임은 React 상태가 아니라 ref 로 바로 고친다. 사이드바에서 항상 실행되는 얼굴이 화면을 다시 그리지 않게 한다.
 * ⚠ 작은 크기(32px 미만)는 사이드바 한 줄이다. 옆 방울과 빛을 빼고 눈 · 입을 굵게 그린다.
 * ⚠ 움직임 줄이기면 흔들림 없이 그 표정의 첫 모양으로 선다. 화면에 보이지 않거나 탭이 숨으면 프레임을 실행하지 않는다.
 * ⚠ 흐림 필터는 그릴 때마다 비싸다. 사이드바처럼 항상 보이는 작은 얼굴은 초당 15프레임만 그린다(`SMALL_FRAME_MS`).
 */
export function HarmonyFace({ mood = "idle", size = 20, className, label }: {
    readonly mood?: HarmonyMood;
    readonly size?: number;
    readonly className?: string;
    /** 주면 그림으로 읽히고(`role="img"`), 없으면 꾸밈으로 숨긴다 */
    readonly label?: string;
})
{
    const id = useId().replace(/:/g, "");
    const small = size < 32;
    const svg = useRef<SVGSVGElement>(null);
    const left = useRef<SVGPathElement>(null);
    const right = useRef<SVGPathElement>(null);
    const beads = useRef<Array<SVGCircleElement | null>>([]);
    const shine = useRef<SVGPathElement>(null);
    const face = useRef<SVGGElement>(null);
    const eyes = useRef<Array<SVGEllipseElement | null>>([]);
    const mouth = useRef<SVGPathElement>(null);
    const moodRef = useRef(mood);

    // 그리는 프레임이 다음 프레임부터 새 표정을 읽는다. 렌더 중에는 ref 를 고치지 않는다
    useEffect(() =>
    {
        moodRef.current = mood;
    }, [mood]);

    useEffect(() =>
    {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        let expression: Expression = EXPRESSIONS[moodRef.current];
        let body: Body = BODIES[moodRef.current];
        let visible = true;
        let frame = 0;
        let drawnAt = 0;
        let blinkUntil = 0;
        let nextBlink = performance.now() + 1500 + Math.random() * 2500;
        const observer = new IntersectionObserver(([entry]) =>
        {
            visible = entry?.isIntersecting ?? true;
        });

        if (svg.current !== null)
        {
            observer.observe(svg.current);
        }

        const draw = (now: number): void =>
        {
            const current = moodRef.current;

            expression = step(expression, EXPRESSIONS[current], reduced);
            body = step(body, BODIES[current], reduced, .12);

            const t = reduced ? 0 : (now / 1000) * body.speed;
            const drift = reduced ? 0 : Math.sin(now / 1250) * 1.5;
            const gap = Math.max(0, body.gap + (reduced ? 0 : Math.sin(t * 1.3) * 2.2));
            const radius = dropletRadius(gap);
            const y = 56 + body.sag * 6;

            left.current?.setAttribute("d", droplet([50 - gap + drift, y], radius, body, t, 0));
            right.current?.setAttribute("d", droplet([50 + gap + drift, y], radius, body, t, 2.1));
            beads.current.forEach((bead, i) =>
            {
                const angle = t * .7 + i * Math.PI;
                const away = radius + 6 + 7 * (.5 + .5 * Math.sin(t * 1.1 + i * 2));

                bead?.setAttribute("cx", (50 + drift + Math.cos(angle) * (away + gap * .6)).toFixed(2));
                bead?.setAttribute("cy", (y + Math.sin(angle) * away * .8).toFixed(2));
                bead?.setAttribute("r", (4 + 2.5 * (.5 + .5 * Math.sin(t * 1.7 + i))).toFixed(2));
            });

            const x = 50 - gap + drift - radius * .55;

            shine.current?.setAttribute("d", `M${x.toFixed(2)} ${y.toFixed(2)} C${x.toFixed(2)} ${(y - 8).toFixed(2)} ${(x + 4).toFixed(2)} ${(y - 14).toFixed(2)} ${(x + 10).toFixed(2)} ${(y - 18).toFixed(2)}`);

            // 눈 · 입. 쉬거나 말하거나 기다릴 때만 가끔 깜박인다
            if (now > nextBlink && (current === "idle" || current === "talking" || current === "waiting"))
            {
                blinkUntil = now + 130;
                nextBlink = now + 2200 + Math.random() * 3000;
            }

            const eye = now < blinkUntil && !reduced ? .08 : expression.eye;
            const open = current === "talking" && !reduced ? .15 + .45 * Math.abs(Math.sin(now / 95)) * (.6 + .4 * Math.sin(now / 410)) : expression.open;
            const faceY = 57 + body.sag * 6 + (reduced ? 0 : Math.sin(t * 1.6) * 1.2);
            const ry = Math.max(.6, (small ? 6.4 : 4.8) * eye);

            eyes.current.forEach((node, i) =>
            {
                node?.setAttribute("cx", ((i === 0 ? 43 : 57) + expression.lookX * 2.4).toFixed(2));
                node?.setAttribute("cy", (faceY - 6 + expression.lookY * 2.4).toFixed(2));
                node?.setAttribute("ry", ry.toFixed(2));
            });

            const w = small ? 8 : 6.5;
            const my = faceY + 7;
            const top = my + expression.curve * 5;
            const bottom = top + open * 11;

            mouth.current?.setAttribute("d", `M${50 - w} ${my.toFixed(2)} Q50 ${top.toFixed(2)} ${50 + w} ${my.toFixed(2)} Q50 ${bottom.toFixed(2)} ${50 - w} ${my.toFixed(2)} Z`);
            face.current?.setAttribute("transform", `rotate(${expression.tilt.toFixed(2)} 50 ${faceY.toFixed(2)})`);
        };

        const loop = (now: number): void =>
        {
            if (visible && !document.hidden && (!small || now - drawnAt >= SMALL_FRAME_MS))
            {
                drawnAt = now;
                draw(now);
            }

            frame = requestAnimationFrame(loop);
        };

        draw(performance.now());

        if (!reduced)
        {
            frame = requestAnimationFrame(loop);
        }

        return () =>
        {
            cancelAnimationFrame(frame);
            observer.disconnect();
        };
    }, [small]);

    // 움직임 줄이기에서는 프레임이 실행되지 않으므로, 표정이 바뀌면 그 즉시 다시 그린다
    useEffect(() =>
    {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
        {
            const expression = EXPRESSIONS[mood];

            eyes.current.forEach((node) => node?.setAttribute("ry", Math.max(.6, (small ? 6.4 : 4.8) * expression.eye).toFixed(2)));
        }
    }, [mood, small]);

    const ink = "color-mix(in oklab, var(--chart-2), black 72%)";

    return (
        <svg
            ref={svg}
            data-slot="harmony-face"
            data-mood={mood}
            viewBox="0 0 100 100"
            width={size}
            height={size}
            className={className}
            {...(label === undefined ? { "aria-hidden": true } : { role: "img", "aria-label": label })}
            style={{ overflow: "visible", flexShrink: 0 }}
        >
            <defs>
                <filter id={`${id}-goo`} x="-30%" y="-30%" width="160%" height="160%">
                    <feGaussianBlur in="SourceGraphic" stdDeviation={4.5} />
                    <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10" />
                </filter>
                <mask id={`${id}-shape`} maskUnits="userSpaceOnUse" x={-20} y={-20} width={140} height={140}>
                    <g filter={`url(#${id}-goo)`} fill="white">
                        <path ref={left} />
                        <path ref={right} />
                        {small ? null : [0, 1].map((i) => <circle key={i} ref={(node) => { beads.current[i] = node; }} r={5} />)}
                    </g>
                </mask>
                <linearGradient id={`${id}-tone`} x1="0" y1="0" x2="1" y2="0">
                    <stop offset=".15" stopColor="var(--chart-3)" />
                    <stop offset=".85" stopColor="var(--chart-2)" />
                </linearGradient>
            </defs>
            <rect x={-20} y={-20} width={140} height={140} fill={`url(#${id}-tone)`} mask={`url(#${id}-shape)`} />
            {small ? null : <path ref={shine} fill="none" stroke="color-mix(in oklab, var(--chart-2), white 75%)" strokeWidth={3} strokeLinecap="round" opacity={.6} />}
            <g ref={face}>
                {[0, 1].map((i) => <ellipse key={i} ref={(node) => { eyes.current[i] = node; }} rx={small ? 5 : 3.6} fill={ink} />)}
                <path ref={mouth} fill={ink} stroke={ink} strokeWidth={small ? 6 : 3} strokeLinecap="round" strokeLinejoin="round" />
            </g>
        </svg>
    );
}
