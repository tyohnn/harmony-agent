import { describe, expect, it } from "vitest";

import { blankConfig, withToolEnabled, withWebFetchDomains } from "@os-playground/agents";

import { definitionSummary } from "./definitionSummary";

/**
 * 심사 화면과 고용 화면이 보이는 게시본의 도구 · 트리거 · 멀티에이전트(2026-11-23 보안 리뷰).
 */
describe("게시본의 구성 요약", () =>
{
    it("켠 도구와 가져올 수 있는 도메인, 트리거마다 종류 · 스케줄 · 말, 멀티에이전트를 한 줄씩 보인다", () =>
    {
        const config = {
            ...withWebFetchDomains(withToolEnabled(withToolEnabled(blankConfig("조사"), "bash", false), "write", false), ["example.com"]),
            triggers: [{ kind: "schedule" as const, cron: "0 9 * * *", timezone: "Asia/Seoul", message: "아침 정리" }, { kind: "webhook" as const, message: "PR 을 봐 줘" }],
        };

        expect(definitionSummary(config)).toEqual([
            { label: "도구", value: "파일 읽기, 파일 내 문자열 교체, URL 콘텐츠 가져오기, 웹 검색" },
            { label: "가져올 수 있는 도메인", value: "example.com" },
            { label: "트리거", value: "스케줄러 · 0 9 * * * (Asia/Seoul) · 「아침 정리」" },
            { label: "트리거", value: "웹훅 · 「PR 을 봐 줘」" },
            { label: "멀티에이전트", value: "쓰지 않음" },
        ]);
    });

    it("web_fetch 를 끄면 도메인 줄이 서지 않고, 허용 도메인이 없으면 제한 없음이다", () =>
    {
        expect(definitionSummary(blankConfig("조사")).find((row) => row.label === "가져올 수 있는 도메인")?.value).toBe("제한 없음");
        expect(definitionSummary(withToolEnabled(blankConfig("조사"), "web_fetch", false)).map((row) => row.label)).not.toContain("가져올 수 있는 도메인");
    });
});
