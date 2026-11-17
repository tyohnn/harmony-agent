/**
 * 드라이브 파일의 바이트(10단계 뒤 「바이트 저장소」). DB 는 내용 대신 바이트의 위치(`DriveBlob`)를 들고, 바이트는 바이트 저장소에 둔다
 * (`docs/decisions/2026-11-05-드라이브의-바이트는-바이트-저장소에-두고-DB는-자리만-든다.md`).
 *
 * ⚠ **키는 덮어쓰지 않는다.** 버전마다 객체 하나이고, 키에 버전의 번호(uuid)가 들어가 같은 키에 두 번 쓰는 일이 없다. 저장소도 있는
 *    키에 쓰기를 거절한다. 그래서 지난 버전의 바이트가 그대로 남는다.
 * ⚠ **키에는 경로를 넣지 않고 파일의 번호를 넣는다.** Supabase Storage 의 객체 이름은 영숫자와 몇몇 기호만 받아 한글 경로를 담지
 *    못하고, 경로는 이름을 바꾸면 달라진다. 파일의 번호(`fileId`)는 경로가 바뀌어도 그대로라 공유 같은 다른 표가 가리킬 수 있다.
 * ⚠ 이 파일은 순수하다. 해시는 커널이 셈해 넘긴다.
 */

import { LINK_EXTENSION, LINK_MEDIA_TYPE } from "@os-playground/apps";

/** 바이트의 위치. DB 가 버전마다 드는 것이다 */
export interface DriveBlob
{
    /** 바이트 저장소의 객체 키(`driveObjectKey`) */
    readonly key: string;
    /** 바이트 수 */
    readonly size: number;
    /** 바이트의 SHA-256(16진수 64자) */
    readonly sha256: string;
    /** 미디어 형식. 텍스트 파일이면 `text/markdown` 처럼 텍스트의 형식이다 */
    readonly mediaType: string;
}

/**
 * 바이트 저장소의 포트. 로컬(파일 시스템)과 Supabase Storage 어댑터가 `packages/store` 에 있고, 테스트는 메모리 구현(`memoryBytes`)을 쓴다.
 *
 * ⚠ 버킷은 비공개다. 읽기는 항상 서버의 드라이브 API 가 판정한 뒤에 이 포트로 하고, 사람에게 바로 주는 경로는 짧게 사는 서명한 주소뿐이다.
 */
export interface ByteStore
{
    /** `memory` · `local` · `supabase` · `closed`(선택하지 못해 닫힌 저장소) */
    readonly kind: string;
    /** 바이트를 둔다. ⚠ 이미 있는 키면 던지고 있던 바이트를 그대로 둔다 */
    put(key: string, bytes: Uint8Array, mediaType: string): Promise<void>;
    /** 없는 키면 `undefined` 다 */
    get(key: string): Promise<Uint8Array | undefined>;
    /** 삭제한다. 없는 키도 조용히 넘긴다 */
    remove(key: string): Promise<void>;
    /** 짧게 사는 서명한 주소. 그런 경로가 없는 저장소(로컬 · 메모리)는 `undefined` 다. `download` 를 주면 그 이름으로 받게 한다 */
    signedUrl(key: string, seconds: number, download?: string): Promise<string | undefined>;
}

/**
 * 파일 하나의 상한: 4MB. 사람이 올리는 바이트는 셸의 서버 함수를 지나는데, Vercel 함수가 받는 본문이 4.5MB 까지다. Supabase Storage 의
 * 표준 올리기(6MB 까지 권함)와 Free 의 전체 상한(50MB)보다도 낮다. 더 큰 파일은 서명한 올리기 주소로 바로 올리는 경로가 있어야 한다.
 */
export const DRIVE_FILE_LIMIT = 4 * 1024 * 1024;

/** 에이전트 · 앱 · 셸이 텍스트로 받는 텍스트 파일의 상한: 1MB. 더 크면 크기와 형식만 알린다(옛 v0 의 파일 상한과 같다) */
export const DRIVE_TEXT_LIMIT = 1024 * 1024;

/** 서명한 주소가 사는 시간(초). 판정을 지난 바로 그 사람이 받을 만큼만 산다 */
export const SIGNED_URL_SECONDS = 60;

const ID = /^[0-9A-Za-z-]+$/;

/**
 * 버전 하나의 객체 키: `drive/<조직>/<공간>/<파일 번호>/<버전 번호(uuid)>`. 버전 번호가 들어가 덮어쓰는 일이 없고, 조직과 공간이 앞에 서서
 * 조직이나 공간 하나를 통째로 삭제할 때 접두사 하나로 선택한다.
 *
 * ⚠ 키는 위치를 찾는 이름일 뿐이다. 어느 파일 · 버전의 바이트인지는 DB 가 버전마다 든 키가 정하고, 키를 풀어 읽지 않는다.
 */
export const driveObjectKey = (parts: { readonly tenantId: string; readonly spaceId: string; readonly fileId: string; readonly versionId: string }): string =>
    `drive/${parts.tenantId}/${parts.spaceId}/${parts.fileId}/${parts.versionId}`;

/**
 * 스킬 버전의 파일 하나의 객체 키: `skills/<조직>/<sha256>`(2026-11-07). 키가 바이트의 해시라 버전이 바뀌어도 같은 파일은 한 번만 둔다.
 */
export const skillObjectKey = (tenantId: string, sha256: string): string => `skills/${tenantId}/${sha256}`;

const SHA256 = /^[0-9a-f]{64}$/;

/** 바이트 저장소가 받는 키인가. 위의 두 모양만 받는다. 어댑터가 키로 파일 시스템 밖이나 다른 버킷으로 나가지 못하게 한다 */
export const validObjectKey = (key: string): boolean =>
{
    const [root, ...parts] = key.split("/");

    if (root === "skills")
    {
        return parts.length === 2 && ID.test(parts[0] ?? "") && SHA256.test(parts[1] ?? "");
    }

    return root === "drive" && parts.length === 4 && parts.every((part) => ID.test(part));
};

const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

/** 받을 수 있는 미디어 형식인가. 매개변수(`; charset=…`)는 받지 않고 떼어 낸 뒤에 확인한다(`plainMediaType`) */
export const validMediaType = (mediaType: string): boolean => mediaType.length <= 127 && MEDIA_TYPE.test(mediaType);

/** `Content-Type` 의 매개변수를 떼고 소문자로 */
export const plainMediaType = (contentType: string): string => (contentType.split(";")[0] ?? "").trim().toLowerCase();

const BY_EXTENSION: Readonly<Record<string, string>> = {
    md: "text/markdown",
    markdown: "text/markdown",
    txt: "text/plain",
    csv: "text/csv",
    tsv: "text/tab-separated-values",
    html: "text/html",
    htm: "text/html",
    css: "text/css",
    json: "application/json",
    yaml: "application/yaml",
    yml: "application/yaml",
    xml: "application/xml",
    js: "text/javascript",
    ts: "text/plain",
    svg: "image/svg+xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    avif: "image/avif",
    pdf: "application/pdf",
    mp3: "audio/mpeg",
    wav: "audio/wav",
    mp4: "video/mp4",
    webm: "video/webm",
    zip: "application/zip",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    // ⚠ 드라이브의 링크(2026-11-06). 형식은 `@os-playground/apps` 의 `link.ts` 가 정한다
    [LINK_EXTENSION]: LINK_MEDIA_TYPE,
};

/** 경로의 확장자로 선택한 미디어 형식. 모르는 확장자는 `fallback`(텍스트로 쓴 파일은 `text/plain`, 올린 파일은 `application/octet-stream`)이다 */
export const mediaTypeOf = (path: string, fallback: string = "text/plain"): string =>
{
    const name = path.split("/").at(-1) ?? "";
    const dot = name.lastIndexOf(".");

    return dot <= 0 ? fallback : (BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? fallback);
};

/** 텍스트로 읽어 넘길 수 있는 형식인가. `text/*` 와 JSON · YAML · XML 계열이다. SVG 는 그림으로 다룬다 */
export const isTextMedia = (mediaType: string): boolean =>
    mediaType.startsWith("text/") || mediaType === "application/json" || mediaType === "application/yaml" || mediaType === "application/xml" || mediaType.endsWith("+json") || (mediaType.endsWith("+xml") && mediaType !== "image/svg+xml");

/** 셸이 같은 출처에서 그대로 보여 줘도 되는 형식. 스크립트를 품을 수 없는 그림만이다. 나머지는 다운로드하기로 준다 */
export const inlineSafe = (mediaType: string): boolean => ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"].includes(mediaType);

/** 테스트와 메모리 DB 가 쓰는 바이트 저장소. 프로세스 안의 맵에 둔다 */
export const memoryBytes = (): ByteStore & { readonly keys: () => ReadonlyArray<string> } =>
{
    const objects = new Map<string, { readonly bytes: Uint8Array; readonly mediaType: string }>();

    return {
        kind: "memory",
        keys: () => [...objects.keys()],
        // ⚠ 도메인은 던지지 않는다. 포트의 약속(있는 키면 실패)은 거절한 약속으로 지킨다
        put: (key, bytes, mediaType) =>
        {
            if (!validObjectKey(key) || objects.has(key))
            {
                return Promise.reject(new Error(validObjectKey(key) ? `이미 있는 키예요: ${key}` : `바이트 저장소가 받지 않는 키예요: ${key}`));
            }

            objects.set(key, { bytes: bytes.slice(), mediaType });

            return Promise.resolve();
        },
        get: async (key) => objects.get(key)?.bytes.slice(),
        remove: async (key) =>
        {
            objects.delete(key);
        },
        signedUrl: async () => undefined,
    };
};
