import { describe, expect, it } from "vitest";

import { specText, type EnvironmentSpec } from "./computer";
import { credentialAllowed, defaultEnvironmentDraft } from "./environment";

/**
 * 배포의 컴퓨터가 뜬 설정을 세션에 남기는 글(`specText`)과, 환경의 금고 줄이 앱 하나의 자격 증명을 쓰게 하는지(`credentialAllowed`).
 */
const spec: EnvironmentSpec = { config: defaultEnvironmentDraft().config, computer: defaultEnvironmentDraft().computer };

describe("컴퓨터가 뜬 설정의 글", () =>
{
    it("칸의 차례와 비운 칸이 달라도 같은 설정이면 같은 글이고, 설정이 바뀌면 다른 글이다", () =>
    {
        const shuffled: EnvironmentSpec = { computer: { app_credentials: spec.computer.app_credentials, drives: spec.computer.drives, resources: spec.computer.resources }, config: { networking: spec.config.networking, type: "cloud", packages: undefined } };

        expect(specText(shuffled)).toBe(specText(spec));
        expect(specText({ ...spec, computer: { ...spec.computer, resources: { vcpus: 4 } } })).not.toBe(specText(spec));
    });
});

describe("환경의 금고 줄", () =>
{
    it("모든 앱이면 어느 앱이든 쓰고, 고른 앱이면 그 번호만 쓰며, 금고 줄을 받지 않은 부름은 조직의 자격 증명을 모두 쓴다", () =>
    {
        expect(credentialAllowed({ type: "all" }, "sample-todo")).toBe(true);
        expect(credentialAllowed({ type: "listed", app_ids: ["sample-todo"] }, "sample-todo")).toBe(true);
        expect(credentialAllowed({ type: "listed", app_ids: ["sample-todo"] }, "other-app")).toBe(false);
        expect(credentialAllowed({ type: "listed", app_ids: [] }, "sample-todo")).toBe(false);
        expect(credentialAllowed(undefined, "sample-todo")).toBe(true);
    });
});
