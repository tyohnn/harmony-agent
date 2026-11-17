import { appToolName, fileOpenersFor, linkOpenersFor, type LinkOpener } from "@os-playground/apps";

import { withGrants } from "./app-consent";
import { listApps } from "./apps";
import { type KernelConfig } from "./config";

/**
 * 드라이브의 링크를 열 수 있는 앱(2026-11-06). 셸이 여는 경로(`drive-links.ts`)과 시스템 도구 `drive.read` 가 함께 쓴다.
 *
 * ⚠ 열 때마다 DB 의 동의로 다시 셈한다(`withGrants`). 지금 「드라이브 링크 열기」(`drive.open`)를 가진 앱의 `opens` 만 본다.
 * ⚠ 시스템 도구가 이 파일을 읽으므로 세션 · 화면의 모듈을 들이지 않는다. 들이면 시스템 도구의 그룹과 서로를 호출하는 고리가 선다.
 */
export const linkOpeners = async (url: string, config: KernelConfig): Promise<ReadonlyArray<LinkOpener>> =>
    linkOpenersFor(await Promise.all((await listApps(config)).map((app) => withGrants(app, config))), url);

/** 드라이브 파일(링크가 아닌)의 형식을 열 수 있는 앱. 링크와 같이 열 때마다 동의를 다시 셈한다(2026-11-06) */
export const fileOpeners = async (mediaType: string, config: KernelConfig): Promise<ReadonlyArray<LinkOpener>> =>
    fileOpenersFor(await Promise.all((await listApps(config)).map((app) => withGrants(app, config))), mediaType);

/** 에이전트가 링크 파일을 읽을 때 함께 줄 열 수 있는 앱. 모델이 호출할 도구 이름(`mcp__<앱>__<도구>`)을 담는다 */
export const linkToolsFor = async (url: string, config: KernelConfig): Promise<ReadonlyArray<{ readonly app: string; readonly name: string; readonly tool: string }>> =>
    (await linkOpeners(url, config)).map((opener) => ({ app: opener.appId, name: opener.name, tool: appToolName(opener.appId, opener.tool) }));
