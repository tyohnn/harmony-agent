import { Schema } from "effect";

import type { SpaceScope } from "@os-playground/agents";
import { checkLink, linkFileName, linkText } from "@os-playground/apps";

import { writeFile, type Saved } from "./driveApi";
import { paths } from "./paths";
import { json, send, type Sent } from "./request";

/**
 * 드라이브의 링크를 붙여 넣고 여는 창구(2026-11-06). 링크는 드라이브 파일(`.link`)이라 붙여 넣기는 드라이브의 쓰기 그대로이고, 열기는 `/api/drive/open` 이다.
 *
 * ⚠ 링크가 아닌 파일도 같은 `/api/drive/open` 으로 연다. 서버가 파일의 형식으로 열 앱을 고르고, 앱의 도구에는 서명한 내려받기 주소를 넘긴다(`input.url`).
 * ⚠ 붙여 넣은 주소는 보내기 전에 도메인의 `checkLink` 로 한 번 재고, 서버가 같은 검사를 다시 한다.
 */
const Link = Schema.Struct({ url: Schema.String, title: Schema.optionalKey(Schema.String) });

const Opener = Schema.Struct({ appId: Schema.String, name: Schema.String, tool: Schema.String });

export type LinkOpener = typeof Opener.Type;

const Widget = Schema.Struct({
    appId: Schema.String,
    tool: Schema.String,
    resourceUri: Schema.String,
    flavor: Schema.Literals(["mcp-app", "openai"]),
    input: Schema.Struct({ url: Schema.String, name: Schema.optionalKey(Schema.String), mediaType: Schema.optionalKey(Schema.String) }),
    result: Schema.Unknown,
    toolMeta: Schema.optionalKey(Schema.Unknown),
});

export const LinkOpening = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("none"), link: Link }),
    Schema.Struct({ kind: Schema.Literal("choose"), link: Link, openers: Schema.Array(Opener) }),
    Schema.Struct({ kind: Schema.Literal("connect"), link: Link, opener: Opener }),
    Schema.Struct({ kind: Schema.Literal("failed"), link: Link, opener: Opener, error: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("opened"), link: Link, opener: Opener, remembered: Schema.Boolean, widget: Widget }),
]);

export type LinkOpening = typeof LinkOpening.Type;

export interface LinkChoice
{
    readonly appId?: string;
    readonly remember?: boolean;
    readonly ask?: boolean;
}

export const openLink = (space: SpaceScope, path: string, choice: LinkChoice = {}): Promise<Sent<LinkOpening>> =>
    send(LinkOpening, paths.driveOpenApi(space, path), json("POST", choice));

const Default = Schema.Struct({
    key: Schema.String,
    subject: Schema.Union([Schema.Struct({ kind: Schema.Literal("host"), host: Schema.String }), Schema.Struct({ kind: Schema.Literal("type"), mediaType: Schema.String })]),
    appId: Schema.String,
    appName: Schema.optionalKey(Schema.String),
    usable: Schema.Boolean,
    updatedAt: Schema.String,
});

export type LinkDefault = typeof Default.Type;

const Defaults = Schema.Struct({ rows: Schema.Array(Default) });

/** 「항상 이 앱으로 열기」로 고른 앱을 모아 본다. 읽지 못하면 `undefined` 다 */
export const fetchLinkDefaults = async (): Promise<ReadonlyArray<LinkDefault> | undefined> =>
{
    const sent = await send(Defaults, paths.linkDefaultsApi());

    return sent.ok ? sent.value.rows : undefined;
};

/** 고른 앱 하나를 잊는다. 다음에 열 때 다시 고르게 한다 */
export const clearLinkDefault = (key: string): Promise<Sent<{ readonly removed: boolean }>> =>
    send(Schema.Struct({ removed: Schema.Boolean }), paths.linkDefaultsApi(key), { method: "DELETE" });

export type SavedLink = { readonly kind: "saved"; readonly path: string } | { readonly kind: "conflict"; readonly path: string } | { readonly kind: "failed"; readonly error: string };

/** 붙여 넣은 링크를 공간의 맨 위에 링크 파일로 둔다. 이름은 제목, 없으면 주소의 호스트다 */
export const saveLink = async (space: SpaceScope, given: { readonly url: string; readonly title?: string }): Promise<SavedLink> =>
{
    const checked = checkLink(given);

    if (!checked.ok)
    {
        return { kind: "failed", error: checked.reason };
    }

    const path = linkFileName(checked.link);
    const saved: Saved = await writeFile(space, { path, content: linkText(checked.link), baseVersion: 0 });

    switch (saved.kind)
    {
        case "failed":
            return saved;
        case "conflict":
            return { kind: "conflict", path };
        default:
            return { kind: "saved", path };
    }
};
