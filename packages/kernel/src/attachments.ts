import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import type { Attachment } from "@os-playground/session";

/**
 * 말에 붙인 파일. 바이트를 작업 폴더의 `.attachments/` 에 두고 이벤트에는 이름과 자리만 적는다.
 *
 * ⚠ **그림은 모델에 그림으로 보내고, 나머지 파일은 자리만 알린다.** 에이전트가 Read 로 그 파일을 읽는다.
 * ⚠ `.attachments/` 는 작업 폴더의 git 이 보지 않는다(`.git/info/exclude`). 바뀐 파일 카드에 첨부가 서지 않게 한다.
 * ⚠ 이름은 파일 이름만 쓴다. 경로가 섞여 오면 버린다. 같은 이름이 겹치지 않게 턴 번호를 붙인다.
 */
export interface Upload
{
    readonly name: string;
    readonly mediaType: string;
    /** base64 */
    readonly data: string;
}

export const ATTACHMENTS_DIR = ".attachments";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

type ImageType = typeof IMAGE_TYPES[number];

export const isImageType = (mediaType: string): mediaType is ImageType => IMAGE_TYPES.some((type) => type === mediaType);

const safeName = (name: string): string => basename(name).replace(/[^\p{L}\p{N}._ -]/gu, "_") || "file";

/**
 * ⚠ **첨부는 세션마다 폴더를 나눈다**(`.attachments/<세션>/`). 배포된 에이전트의 세션들은 홈 폴더 하나를 함께 쓰므로, 한 폴더에 모으면 다른 세션
 *    (비공개 채널 · 남의 DM)의 첨부와 섞인다. 파일 창구는 이 세션의 이벤트가 적은 자리만 연다(`catalog`).
 */
export const saveAttachments = (cwd: string, sessionId: string, uploads: ReadonlyArray<Upload>, stamp: number): ReadonlyArray<Attachment> =>
{
    if (uploads.length === 0)
    {
        return [];
    }

    const dir = join(ATTACHMENTS_DIR, safeName(sessionId));

    mkdirSync(join(cwd, dir), { recursive: true });

    return uploads.map((upload, index) =>
    {
        const bytes = Buffer.from(upload.data, "base64");
        const path = join(dir, `${stamp}-${index + 1}-${safeName(upload.name)}`);

        writeFileSync(join(cwd, path), bytes);

        return { kind: isImageType(upload.mediaType) ? "image" : "file", name: upload.name, mediaType: upload.mediaType, size: bytes.length, path };
    });
};

export interface ImageBlock
{
    readonly type: "image";
    readonly source: { readonly type: "base64"; readonly media_type: ImageType; readonly data: string };
}

/** 그림 첨부를 모델에 보낼 블록으로 읽는다 */
export const imageBlocks = (cwd: string, attachments: ReadonlyArray<Attachment>): ReadonlyArray<ImageBlock> =>
    attachments.flatMap((attachment): ReadonlyArray<ImageBlock> =>
        attachment.kind === "image" && isImageType(attachment.mediaType)
            ? [{ type: "image", source: { type: "base64", media_type: attachment.mediaType, data: readFileSync(join(cwd, attachment.path)).toString("base64") } }]
            : []);

/**
 * 모델에 보낼 글. 발췌는 인용(`>`)으로 앞에 두고, 그림이 아닌 첨부는 자리를 뒤에 알린다.
 *
 * ⚠ 사람이 적은 글은 그대로 둔다. 녹화를 재생할 때는 사람이 적은 글로 차례를 맞춘다.
 */
export const composePrompt = (text: string, excerpts: ReadonlyArray<string>, attachments: ReadonlyArray<Attachment>): string =>
{
    const quoted = excerpts.map((excerpt) => excerpt.split("\n").map((line) => `> ${line}`).join("\n"));
    const files = attachments.filter((attachment) => attachment.kind === "file").map((attachment) => `- ${attachment.path} (${attachment.name})`);

    return [
        ...quoted,
        text,
        ...(files.length === 0 ? [] : [`첨부한 파일:\n${files.join("\n")}`]),
    ].join("\n\n");
};
