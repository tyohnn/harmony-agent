import { isTextMedia } from "./drive-bytes";

/**
 * 독립 스킬의 스토어 게시의 순수 규칙(2026-11-10). 누가 올리고 거두고 추가하는지, 어떤 파일을 업로드할 수 있는지를 한곳에 둔다. 커널(`skill-store.ts`)은 이 판정을
 * 호출하기만 한다.
 *
 * ⚠ 올리기 · 거두기 · 추가는 조직 소유자만 한다. 심사는 심사자 명부(`isReviewerOf`)가 따로 정한다.
 * ⚠ 텍스트 파일만 업로드하고, 한 줄은 합쳐 `LISTING_BYTES_LIMIT` 까지다. 판정은 파일의 형식과 크기(DB 의 `SkillFile`)로 하므로 바이트를 읽기 전에 거절할 수 있다.
 */
export const LISTING_BYTES_LIMIT = 512 * 1024;

/** 스토어에 올리고 거두고 추가할 수 있는 역할인가 */
export const canManageListing = (role: string | undefined): boolean => role === "owner";

/** 올릴 파일들에서 나는 문제. 없으면 `undefined` 다. 텍스트 파일이 아닌 것이 먼저, 그다음 합친 크기다 */
export const listingFilesProblem = (files: ReadonlyArray<{ readonly path: string; readonly mediaType: string; readonly size: number }>): string | undefined =>
{
    const binary = files.find((file) => !isTextMedia(file.mediaType));

    if (binary !== undefined)
    {
        return `텍스트 파일만 업로드할 수 있어요. 올리지 못하는 파일: ${binary.path}`;
    }

    return files.reduce((sum, file) => sum + file.size, 0) > LISTING_BYTES_LIMIT ? `합쳐서 ${LISTING_BYTES_LIMIT / 1024}KB까지 올릴 수 있어요.` : undefined;
};
