import { Option, Schema } from "effect";

/**
 * 드라이브의 문서 미리 보기(PDF · DOCX · PPTX · XLSX)를 셸과 미리 보기 프레임이 함께 읽는 모양.
 *
 * ⚠ **미리 보기 프레임은 출처가 없다.** `/drive-preview` 는 `sandbox allow-scripts` 로만 서서(iframe 의 속성과 응답의 CSP 두 겹) 셸의 쿠키 ·
 *    저장소 · 창구에 닿지 못한다. 그래서 프레임은 바이트를 스스로 받지 않고, 셸이 드라이브 창구(`/api/drive/raw`)에서 판정을 지나 받은
 *    바이트를 메시지로 넘긴다.
 * ⚠ 프레임이 보내는 메시지의 출처는 `"null"` 이다. 셸은 출처 대신 보낸 window(`event.source`)가 제가 연 프레임인지로 가린다.
 * ⚠ 어느 방식으로 그릴지는 형식이 먼저이고, 형식이 뭉뚱그려 적혔으면(`application/octet-stream` 등) 확장자로 선택한다.
 */
export const PREVIEW_PATH = "/drive-preview";

export const PREVIEW_KINDS = ["pdf", "docx", "pptx", "xlsx"] as const;

export type PreviewKind = typeof PREVIEW_KINDS[number];

const BY_MEDIA_TYPE: Readonly<Record<string, PreviewKind>> = {
    "application/pdf": "pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};

/** 형식이 이것들이면 무엇인지 말하지 않은 것으로 보고 확장자를 읽는다 */
const VAGUE = ["", "application/octet-stream", "application/zip", "application/x-zip-compressed", "binary/octet-stream"];

/** 미리 볼 수 있는 파일이면 그리는 방식을, 아니면 `undefined` 를 돌려준다 */
export const previewKindOf = (mediaType: string, path: string): PreviewKind | undefined =>
{
    const type = mediaType.split(";")[0]?.trim().toLowerCase() ?? "";
    const known = BY_MEDIA_TYPE[type];

    if (known !== undefined)
    {
        return known;
    }

    if (!VAGUE.includes(type))
    {
        return undefined;
    }

    const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? "";

    return PREVIEW_KINDS.find((kind) => kind === extension);
};

/** 프레임이 셸에 보내는 메시지. 준비됨 · 그림 · 실패 셋이다 */
const FromFrame = Schema.Union([
    Schema.Struct({ type: Schema.Literal("drive-preview/ready") }),
    Schema.Struct({ type: Schema.Literal("drive-preview/shown") }),
    Schema.Struct({ type: Schema.Literal("drive-preview/failed") }),
]);

export type FrameMessage = typeof FromFrame.Type;

/** 셸이 프레임에 보내는 메시지. 그리는 방식 · 파일 이름 · 바이트 하나다 */
const ToFrame = Schema.Struct({
    type: Schema.Literal("drive-preview/show"),
    kind: Schema.Literals(PREVIEW_KINDS),
    name: Schema.String,
    bytes: Schema.instanceOf(ArrayBuffer),
});

export type ShowMessage = typeof ToFrame.Type;

export const readFrameMessage = (data: unknown): FrameMessage | undefined => Option.getOrUndefined(Schema.decodeUnknownOption(FromFrame)(data));

export const readShowMessage = (data: unknown): ShowMessage | undefined => Option.getOrUndefined(Schema.decodeUnknownOption(ToFrame)(data));
