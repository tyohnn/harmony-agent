import { describe, expect, it } from "vitest";

import { emptyLedger, memoryStore } from "@os-playground/agents";

import { ensureTenant, localConfig } from "./config";

const base = { PATH: "/usr/bin", HTTPS_PROXY: "http://proxy" };

describe("커널 설정", () =>
{
    it("실물 모드를 켜지 않으면 녹취를 재생한다", () =>
    {
        expect(localConfig({ ...base }, "/").mode).toBe("replay");
        expect(localConfig({ ...base, KERNEL_MODE: "real" }, "/").mode).toBe("real");
    });

    it("바깥 클로드 코드 세션의 변수는 SDK 에 넘기지 않고, 프록시 같은 나머지는 넘긴다", () =>
    {
        const config = localConfig({ ...base, CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli", ANTHROPIC_MODEL: "x" }, "/");

        expect(config.sdkEnv).not.toHaveProperty("CLAUDECODE");
        expect(config.sdkEnv).not.toHaveProperty("CLAUDE_CODE_ENTRYPOINT");
        expect(config.sdkEnv).not.toHaveProperty("ANTHROPIC_MODEL");
        expect(config.sdkEnv).toMatchObject({ HTTPS_PROXY: "http://proxy" });
    });

    it("세션의 기록은 사람의 ~/.claude 가 아니라 저장소 안의 .sessions/.claude 에 쌓인다", () =>
    {
        expect(localConfig({ ...base }, "/repo").sdkEnv.CLAUDE_CONFIG_DIR).toMatch(/\.sessions\/\.claude$/);
    });

    it("Console 열쇠가 있으면 Anthropic 에 바로 가고 Opus 5.5 를 쓴다", () =>
    {
        const config = localConfig({ ...base, ANTHROPIC_API_KEY: "sk-ant", AI_GATEWAY_API_KEY: "gw" }, "/");

        expect(config.route).toBe("anthropic");
        expect(config.model).toBe("claude-opus-5-5");
        expect(config.sdkEnv).toMatchObject({ ANTHROPIC_API_KEY: "sk-ant" });
        expect(config.sdkEnv).not.toHaveProperty("ANTHROPIC_BASE_URL");
    });

    it("CLAUDE_API_KEY 가 있으면 ANTHROPIC_API_KEY 와 게이트웨이보다 먼저 쓰고, SDK 에는 ANTHROPIC_API_KEY 로 넘긴다", () =>
    {
        const config = localConfig({ ...base, CLAUDE_API_KEY: "sk-claude", ANTHROPIC_API_KEY: "sk-ant", AI_GATEWAY_API_KEY: "gw" }, "/");

        expect(config.route).toBe("anthropic");
        expect(config.sdkEnv).toMatchObject({ ANTHROPIC_API_KEY: "sk-claude" });
        expect(config.sdkEnv).not.toHaveProperty("CLAUDE_API_KEY");
        expect(config.sdkEnv).not.toHaveProperty("ANTHROPIC_AUTH_TOKEN");
    });

    it("Console 열쇠가 없고 게이트웨이 열쇠가 있으면 게이트웨이를 지나고, 빈 ANTHROPIC_API_KEY 를 함께 넘긴다", () =>
    {
        const config = localConfig({ ...base, AI_GATEWAY_API_KEY: "gw" }, "/");

        expect(config.route).toBe("gateway");
        expect(config.model).toBe("anthropic/claude-opus-5.5");
        expect(config.sdkEnv).toMatchObject({ ANTHROPIC_BASE_URL: "https://ai-gateway.vercel.sh/claude-code", ANTHROPIC_AUTH_TOKEN: "gw", ANTHROPIC_API_KEY: "" });
    });

    it("모델을 주면 열쇠의 길과 관계없이 그 모델을 쓴다", () =>
    {
        expect(localConfig({ ...base, AI_GATEWAY_API_KEY: "gw", KERNEL_MODEL: "anthropic/claude-haiku-5.5" }, "/").model).toBe("anthropic/claude-haiku-5.5");
    });

    it("로컬이 아닌 조직의 이름은 번호로 덮지 않는다. 그 조직을 세운 쪽이 정한 이름이다", async () =>
    {
        const state = emptyLedger();
        const store = memoryStore(state);
        const tenantId = "00000000-0000-4000-8000-0000000000b0";

        await store.ensureTenant({ id: tenantId, name: "나 커피" });
        await ensureTenant({ ...localConfig({ ...base }, "/"), store, tenantId });

        expect(state.tenants[tenantId]?.name).toBe("나 커피");
    });

    it("재생 속도가 숫자가 아니거나 음수면 기본값 4 를 쓴다", () =>
    {
        expect(localConfig({ ...base, KERNEL_REPLAY_SPEED: "fast" }, "/").replaySpeed).toBe(4);
        expect(localConfig({ ...base, KERNEL_REPLAY_SPEED: "-1" }, "/").replaySpeed).toBe(4);
        expect(localConfig({ ...base, KERNEL_REPLAY_SPEED: "0" }, "/").replaySpeed).toBe(0);
    });
});
