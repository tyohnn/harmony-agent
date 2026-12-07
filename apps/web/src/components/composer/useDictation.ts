"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 받아쓰기. 브라우저의 음성 인식(Web Speech API)이 있으면 쓴다. 없으면 단추가 잠긴다.
 *
 * ⚠ 표준 타입이 없어 쓰는 칸만 좁게 적는다. 한국어(`ko-KR`)로 듣고, 한 문장이 끝날 때마다 입력칸 뒤에 붙인다.
 */
interface Recognition
{
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    onresult: ((event: { readonly results: ArrayLike<ArrayLike<{ readonly transcript: string }> & { readonly isFinal: boolean }>; readonly resultIndex: number }) => void) | null;
    onend: (() => void) | null;
    start: () => void;
    stop: () => void;
}

type RecognitionConstructor = new () => Recognition;

const recognitionOf = (): RecognitionConstructor | undefined =>
{
    if (typeof window === "undefined")
    {
        return undefined;
    }

    const candidates: ReadonlyArray<unknown> = [Reflect.get(window, "SpeechRecognition"), Reflect.get(window, "webkitSpeechRecognition")];
    const found = candidates.find((candidate) => typeof candidate === "function");

    return typeof found === "function" ? (found as RecognitionConstructor) : undefined;
};

export const useDictation = (onHeard: (text: string) => void): { readonly supported: boolean; readonly listening: boolean; readonly toggle: () => void } =>
{
    const [supported, setSupported] = useState(false);
    const [listening, setListening] = useState(false);
    const recognition = useRef<Recognition | null>(null);
    const heard = useRef(onHeard);

    heard.current = onHeard;

    useEffect(() => setSupported(recognitionOf() !== undefined), []);

    const toggle = (): void =>
    {
        if (listening)
        {
            recognition.current?.stop();

            return;
        }

        const Constructor = recognitionOf();

        if (Constructor === undefined)
        {
            return;
        }

        const next = new Constructor();

        next.lang = "ko-KR";
        next.continuous = true;
        next.interimResults = false;
        next.onresult = (event) =>
        {
            for (let index = event.resultIndex; index < event.results.length; index += 1)
            {
                const result = event.results[index];

                if (result?.isFinal === true && result[0] !== undefined)
                {
                    heard.current(result[0].transcript.trim());
                }
            }
        };
        next.onend = () => setListening(false);
        recognition.current = next;
        next.start();
        setListening(true);
    };

    return { supported, listening, toggle };
};
