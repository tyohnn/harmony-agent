"use client";

import type { CSSProperties } from "react";

import { MAX_SLIDES, type Box, type Deck, type Slide } from "./pptx";

/**
 * PPTX 의 슬라이드를 위에서 아래로 늘어놓는다. 슬라이드는 폭을 채우고 비율을 지키며, 상자는 슬라이드에 대한 비율로 선다.
 *
 * ⚠ 글자 크기는 슬라이드 폭에 대한 비율(`cqw`)로 적는다. 프레임의 폭이 바뀌어도 텍스트와 상자가 함께 줄고 는다.
 */
export function DeckView({ deck }: { readonly deck: Deck })
{
    if (deck.slides.length === 0)
    {
        return <p className="p-4 text-muted-foreground">빈 프레젠테이션이에요.</p>;
    }

    return (
        <div className="flex flex-col items-center gap-4 p-4">
            {deck.slides.map((slide, index) => <SlideFrame key={index} slide={slide} number={index + 1} deck={deck} />)}
            {deck.truncated ? <p role="status" className="text-[length:var(--ui-text-sm)] text-muted-foreground">앞의 {MAX_SLIDES}장만 보여요. 전체는 받아서 열어 주세요.</p> : null}
        </div>
    );
}

function SlideFrame({ slide, number, deck }: { readonly slide: Slide; readonly number: number; readonly deck: Deck })
{
    // 1pt 를 슬라이드 폭의 몇 cqw 로 그릴지
    const unit = 100 / deck.width;

    return (
        <section
            aria-label={`슬라이드 ${number}`}
            className="relative w-full max-w-5xl overflow-hidden shadow-sm [container-type:inline-size]"
            style={{ aspectRatio: `${deck.width} / ${deck.height}`, background: slide.background ?? "#ffffff", color: "#1f1f1f", colorScheme: "light" }}
        >
            {slide.boxes.map((box, index) => <BoxView key={index} box={box} unit={unit} />)}
        </section>
    );
}

const pt = (size: number, unit: number): string => `${(size * unit).toFixed(3)}cqw`;

function BoxView({ box, unit }: { readonly box: Box; readonly unit: number })
{
    const frame: CSSProperties = { position: "absolute", left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` };

    switch (box.kind)
    {
        case "image":
            return <img src={box.src} alt="" style={frame} className="object-contain" />;
        case "table":
            return (
                <table style={{ ...frame, fontSize: pt(box.size, unit) }} className="table-fixed border-collapse">
                    <tbody>
                        {box.rows.map((row, at) => (
                            <tr key={at}>
                                {row.map((cell, index) => <td key={index} className="border border-neutral-400 px-[0.4em] py-[0.2em] align-top whitespace-pre-wrap">{cell}</td>)}
                            </tr>
                        ))}
                    </tbody>
                </table>
            );
        case "text":
            return (
                <div
                    style={{
                        ...frame,
                        background: box.fill,
                        fontSize: pt(box.size, unit),
                        justifyContent: box.anchor === "middle" ? "center" : box.anchor === "bottom" ? "flex-end" : "flex-start",
                        padding: `${pt(3.6, unit)} ${pt(7.2, unit)}`,
                    }}
                    className="flex flex-col overflow-hidden leading-tight"
                >
                    {box.paragraphs.map((paragraph, at) => (
                        <p key={at} style={{ textAlign: paragraph.align }} className="min-h-[1em] break-words whitespace-pre-wrap">
                            {paragraph.runs.map((run, index) => (
                                <span
                                    key={index}
                                    style={{
                                        fontSize: run.size === undefined ? undefined : pt(run.size, unit),
                                        fontWeight: run.bold ? 700 : undefined,
                                        fontStyle: run.italic ? "italic" : undefined,
                                        color: run.color,
                                    }}
                                >
                                    {run.text}
                                </span>
                            ))}
                        </p>
                    ))}
                </div>
            );
    }
}
