import { readFileSync } from "node:fs";

import type { SDKControlGetContextUsageResponse } from "@anthropic-ai/claude-agent-sdk";
import { decodeRecording } from "@os-playground/session";

import { serve } from "../runner/serve";
import { fakeSdk, stepsOf } from "./fake-sdk";

/**
 * 가짜 SDK 로 실행되는 실행기 프로세스의 입구. 로컬 어댑터의 자식 프로세스 경로를 모델 없이 테스트한다(`real-order.test.ts`).
 *
 * ⚠ 녹화는 환경 변수로 받는다. `FAKE_RECORDING`(녹화 파일) · `FAKE_CWD`(녹화의 `{{cwd}}`) · `FAKE_ROOT`(녹화의 `{{root}}`).
 */
console.log = console.error;
console.info = console.error;
console.debug = console.error;

const decoded = decodeRecording(readFileSync(process.env.FAKE_RECORDING ?? "", "utf8"), { cwd: process.env.FAKE_CWD ?? "", root: process.env.FAKE_ROOT ?? "" });
const entries = decoded.ok ? decoded.recording.entries : [];
const raw = entries.find((entry) => entry.event.kind === "context.usage")?.raw;

/** 녹화의 문맥 크기. SDK 가 돌려준 값을 그대로 적었으므로 모양만 확인한다 */
const isUsage = (value: unknown): value is SDKControlGetContextUsageResponse => typeof value === "object" && value !== null && "totalTokens" in value && "categories" in value;

const fake = fakeSdk(stepsOf(entries), isUsage(raw) ? raw : undefined);

void serve(process.stdin, (line) => process.stdout.write(line), fake.sdk, process.env).then(() => process.stdout.write("", () => process.exit(0)));
