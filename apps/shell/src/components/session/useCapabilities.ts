"use client";

import { useEffect, useState } from "react";

import { DEFAULT_EFFORT, DEFAULT_MODE, DEFAULT_MODEL, type TurnOptions } from "@os-playground/session";

import { paths } from "@/lib/paths";

/**
 * 입력칸이 쓰는 것. 슬래시 명령 · 커넥터(가장 늦은 세션이 SDK 에서 받은 것)와, 고른 모델 · 노력 · 권한 방식의 기본값.
 *
 * ⚠ 고른 것은 이 브라우저에 기억한다(`localStorage`). 새 세션을 열 때 지난번에 고른 것으로 시작한다. 읽지 못하면 기본값이다.
 */
export interface Capabilities
{
    readonly slashCommands: ReadonlyArray<string>;
    readonly mcpServers: ReadonlyArray<{ readonly name: string; readonly status: string }>;
}

const KEY = "os-playground:turn-options";

export const DEFAULT_OPTIONS: TurnOptions = { model: DEFAULT_MODEL, effort: DEFAULT_EFFORT, mode: DEFAULT_MODE };

const isStrings = (value: unknown): value is ReadonlyArray<string> => Array.isArray(value) && value.every((item) => typeof item === "string");

export const useCapabilities = (): Capabilities =>
{
    const [capabilities, setCapabilities] = useState<Capabilities>({ slashCommands: [], mcpServers: [] });

    useEffect(() =>
    {
        void fetch(paths.capabilitiesApi())
            .then(async (response) => (await response.json()) as unknown)
            .then((body) =>
            {
                if (typeof body === "object" && body !== null && "slashCommands" in body && isStrings(body.slashCommands))
                {
                    setCapabilities({ slashCommands: body.slashCommands, mcpServers: [] });
                }
            })
            .catch(() => undefined);
    }, []);

    return capabilities;
};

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
