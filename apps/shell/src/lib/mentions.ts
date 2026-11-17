import { Schema } from "effect";

import { Mention } from "@os-playground/session";

/**
 * 입력칸의 `@` 멘션(2026-11-08). 텍스트 끝의 `@낱말` 로 파일 · 채널 · 앱을 거르고, 선택한 것은 말 앞부분의 칩으로 선다.
 *
 * ⚠ 선택한 것은 텍스트에 남기지 않고 말과 함께 `mentions` 로 보낸다. 커널은 DM 에서만 로드한다.
 */
export const MentionCandidate = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("file"), space: Schema.String, path: Schema.String, label: Schema.String, detail: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("channel"), channel: Schema.String, label: Schema.String, detail: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("app"), appId: Schema.String, label: Schema.String, detail: Schema.String }),
]);

export type MentionCandidate = typeof MentionCandidate.Type;

export type { Mention };

/** 목록에 한 번에 세우는 후보의 수 */
export const MENTION_LIMIT = 8;

/** 텍스트 끝의 `@낱말`. 없으면 `undefined` 다(`@` 앞은 텍스트의 처음이거나 빈칸이어야 한다) */
export const mentionQuery = (text: string): string | undefined => /(^|\s)@([^\s@]*)$/.exec(text)?.[2];

/** 같은 것을 가리키는지 견줄 키 */
export const mentionKey = (mention: Mention): string =>
{
    switch (mention.kind)
    {
        case "file":
            return `file:${mention.space}:${mention.path}`;
        case "channel":
            return `channel:${mention.channel}`;
        case "app":
            return `app:${mention.appId}`;
    }
};

/** `@` 뒤의 텍스트로 후보를 거른다. 이름이 그 텍스트로 시작하는 것을 앞에, 이름이나 설명에 든 것을 뒤에 두고, 이미 선택한 것은 뺀다 */
export const mentionMatches = (text: string, candidates: ReadonlyArray<MentionCandidate>, picked: ReadonlyArray<Mention>): ReadonlyArray<MentionCandidate> | undefined =>
{
    const query = mentionQuery(text);

    if (query === undefined)
    {
        return undefined;
    }

    const lower = query.toLowerCase();
    const taken = new Set(picked.map(mentionKey));
    const open = candidates.filter((candidate) => !taken.has(mentionKey(candidate)));
    const starts = open.filter((candidate) => candidate.label.toLowerCase().startsWith(lower));
    const contains = open.filter((candidate) => !candidate.label.toLowerCase().startsWith(lower) && `${candidate.label} ${candidate.detail}`.toLowerCase().includes(lower));

    return [...starts, ...contains].slice(0, MENTION_LIMIT);
};

/**
 * 목록 줄의 오른쪽에 남길 설명. 종류는 줄 왼쪽의 아이콘이 말하므로 채널 · 앱은 비우고(「팀 채널」이 줄마다 되풀이되지 않게, 2026-11-09),
 * 파일은 이름이 같은 파일을 구분하도록 공간 · 경로를 남긴다
 */
export const mentionDetail = (candidate: MentionCandidate): string | undefined => (candidate.kind === "file" ? candidate.detail : undefined);

/** 선택한 뒤의 텍스트. 텍스트 끝의 `@낱말` 을 뺀다 */
export const withoutQuery = (text: string): string => text.replace(/(^|\s)@[^\s@]*$/, "$1");

/** 선택한 것을 더한다. 후보의 설명은 떼고, 이미 있으면 그대로다 */
export const addMention = (picked: ReadonlyArray<Mention>, candidate: MentionCandidate): ReadonlyArray<Mention> =>
{
    const mention: Mention = candidate.kind === "file"
        ? { kind: "file", space: candidate.space, path: candidate.path, label: candidate.label }
        : candidate.kind === "channel"
            ? { kind: "channel", channel: candidate.channel, label: candidate.label }
            : { kind: "app", appId: candidate.appId, label: candidate.label };

    return picked.some((other) => mentionKey(other) === mentionKey(mention)) ? picked : [...picked, mention];
};
