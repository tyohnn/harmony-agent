import type { ChannelScope } from "@os-playground/kernel";

/** 주소의 채널(`team` · `project` 와 번호)을 커널의 채널로 옮긴다. 모르는 갈래면 `undefined` 다 */
export const channelScopeOf = (kind: string, id: string): ChannelScope | undefined =>
    kind === "team" ? { kind: "team", teamId: id } : kind === "project" ? { kind: "project", projectId: id } : undefined;
