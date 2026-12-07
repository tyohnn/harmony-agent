import type { ChannelScope } from "@os-playground/kernel";

/**
 * 주소의 채널(`project` 와 번호)을 커널의 채널로 옮긴다. 모르는 갈래면 `undefined` 이고 창구는 없는 채널과 같은 404 로 답한다.
 * 팀 채널(`team`)은 2026-11-20 에 걷어 모르는 갈래다.
 */
export const channelScopeOf = (kind: string, id: string): ChannelScope | undefined => (kind === "project" ? { kind: "project", projectId: id } : undefined);
