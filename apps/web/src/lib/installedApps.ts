import { Schema } from "effect";

import { AppManifest, AppPermission } from "@os-playground/apps";

import { AppLogoView, AppSkillView } from "./store";

/**
 * 설치한 앱(`GET /api/apps`)의 한 줄. 매니페스트에 허용한 권한 · 로고 · 앱에 든 스킬이 붙는다. 서버의 첫 읽기와 「설치한 앱」 화면이 함께 읽는다.
 */
/** 설치의 출처. 커널의 `InstallKind` 와 짝이다 */
export const InstallKind = Schema.Literals(["org", "connector", "listing", "version", "upload", "custom", "pasted"]);

export type InstallKind = typeof InstallKind.Type;

export const InstalledApp = Schema.Struct({
    ...AppManifest.fields,
    granted: Schema.Array(AppPermission),
    kind: Schema.optionalKey(InstallKind),
    logo: Schema.optionalKey(AppLogoView),
    skills: Schema.optionalKey(Schema.Array(AppSkillView)),
});

export type InstalledApp = typeof InstalledApp.Type;
