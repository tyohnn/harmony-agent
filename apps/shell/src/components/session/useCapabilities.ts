"use client";

import { DEFAULT_EFFORT, DEFAULT_MODE, DEFAULT_MODEL, type TurnOptions } from "@os-playground/session";

/**
 * 입력칸이 고른 모델 · 노력 · 권한 방식의 기본값.
 *
 * ⚠ 고른 것은 이 브라우저에 기억한다(`localStorage`). 새 세션을 열 때 지난번에 고른 것으로 시작한다. 읽지 못하면 기본값이다.
 */
const KEY = "os-playground:turn-options";

export const DEFAULT_OPTIONS: TurnOptions = { model: DEFAULT_MODEL, effort: DEFAULT_EFFORT, mode: DEFAULT_MODE };

export const storedOptions = (): TurnOptions =>
{
    try
    {
        const value: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "null");

        if (typeof value !== "object" || value === null)
        {
            return DEFAULT_OPTIONS;
        }

        const pick = (name: string): string | undefined => (name in value && typeof Reflect.get(value, name) === "string" ? String(Reflect.get(value, name)) : undefined);
        const model = pick("model");
        const effort = pick("effort");
        const mode = pick("mode");

        return {
            ...DEFAULT_OPTIONS,
            ...(model === undefined ? {} : { model }),
            ...(effort === undefined ? {} : { effort }),
            ...(mode === undefined ? {} : { mode }),
            ...(Reflect.get(value, "ultracode") === true ? { ultracode: true } : {}),
        };
    }
    catch
    {
        return DEFAULT_OPTIONS;
    }
};

export const storeOptions = (options: TurnOptions): void =>
{
    try
    {
        window.localStorage.setItem(KEY, JSON.stringify(options));
    }
    catch
    {
        // 기억하지 못해도 고른 것은 이번 화면에서 그대로 쓴다
    }
};
