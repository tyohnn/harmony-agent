import { readFileSync } from "node:fs";

import { decodeRecording } from "@os-playground/session";

import { serve } from "../runner/serve";
import { fakeSdk, stepsOf } from "./fake-sdk";

/**
 * 가짜 SDK 로 도는 실행기 프로세스의 입구. 로컬 어댑터의 자식 프로세스 길을 모델 없이 잰다(`real-order.test.ts`).
 *
 * ⚠ 녹취는 환경 변수로 받는다. `FAKE_RECORDING`(녹취 파일) · `FAKE_CWD`(녹취의 `{{cwd}}`) · `FAKE_ROOT`(녹취의 `{{root}}`).
 */
console.log = console.error;

const decoded = decodeRecording(readFileSync(process.env.FAKE_RECORDING ?? "", "utf8"), { cwd: process.env.FAKE_CWD ?? "", root: process.env.FAKE_ROOT ?? "" });
const entries = decoded.ok ? decoded.recording.entries : [];
const usage = entries.find((entry) => entry.event.kind === "context.usage")?.raw;
const fake = fakeSdk(stepsOf(entries), usage === undefined ? undefined : JSON.parse(JSON.stringify(usage)));

void serve(process.stdin, (line) => process.stdout.write(line), fake.sdk, process.env).then(() => process.stdout.write("", () => process.exit(0)));
