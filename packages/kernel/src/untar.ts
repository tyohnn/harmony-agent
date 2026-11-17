import { Gunzip } from "fflate";

import { type SeedFile } from "./workspace";

/**
 * 깃허브의 tar.gz 를 메모리에서 파일로 푼다(2026-11-08). 서버(Vercel 함수)에 `tar` 가 없을 수 있어 바깥 명령을 호출하지 않는다.
 *
 * ⚠ 맨 위 폴더(`<owner>-<name>-<sha>/`) 하나를 제거한다(`tar --strip-components=1` 과 같다).
 * ⚠ 보통 파일만 꺼낸다. 폴더는 파일의 경로로 서고, 링크 · 장치 · 그 밖의 항목은 건너뛴다. 절대 경로와 `..` 이 든 경로는 아카이브 전체를 거절한다.
 * ⚠ 긴 경로는 pax 헤더(`x`, GitHub 의 방식)와 GNU 헤더(`L`)를 함께 읽는다. 전역 pax 헤더(`g`, GitHub 이 커밋 번호를 담는다)는 건너뛴다.
 * ⚠ 풀린 크기에 끝이 있다(`limit`). 넘으면 던진다. 작은 tar.gz 가 아주 크게 풀리는 아카이브를 막는다.
 */
export class UntarError extends Error
{
    constructor(message: string)
    {
        super(message);
        this.name = "UntarError";
    }
}

/** tar.gz 를 다 풀어 tar 바이트로. 끝을 넘으면 던진다 */
const gunzip = (bytes: Uint8Array, limit: number): Uint8Array =>
{
    const chunks: Array<Uint8Array> = [];
    let size = 0;
    const stream = new Gunzip((chunk) =>
    {
        size += chunk.byteLength;

        if (size > limit)
        {
            throw new UntarError("풀린 크기가 끝을 넘었다");
        }

        chunks.push(chunk);
    });

    stream.push(bytes, true);

    return Buffer.concat(chunks);
};

const decoder = new TextDecoder();

/** 헤더의 문자열 칸. NUL 앞까지다 */
const text = (block: Uint8Array, start: number, length: number): string =>
{
    const field = block.subarray(start, start + length);
    const end = field.indexOf(0);

    return decoder.decode(end === -1 ? field : field.subarray(0, end));
};

/** 헤더의 8진수 칸 */
const octal = (block: Uint8Array, start: number, length: number): number =>
{
    const value = text(block, start, length).trim();

    return value === "" ? 0 : parseInt(value, 8);
};

/** pax 헤더의 `path` 값. 줄마다 `<길이> <키>=<값>\n` 이다 */
const paxPath = (body: Uint8Array): string | undefined =>
{
    let rest = decoder.decode(body);
    let found: string | undefined;

    while (rest.length > 0)
    {
        const space = rest.indexOf(" ");
        const length = Number(rest.slice(0, space));

        if (space <= 0 || !Number.isInteger(length) || length <= space)
        {
            break;
        }

        // ⚠ 길이는 바이트다. 한글 경로도 있으니 바이트로 자른다
        const recordBytes = Buffer.from(rest, "utf8").subarray(0, length).toString("utf8");
        const record = recordBytes.slice(space + 1, recordBytes.endsWith("\n") ? -1 : undefined);
        const equals = record.indexOf("=");

        if (equals > 0 && record.slice(0, equals) === "path")
        {
            found = record.slice(equals + 1);
        }

        rest = rest.slice(recordBytes.length);
    }

    return found;
};

/** 맨 위 폴더를 제거한 경로. 제거하고 남는 것이 없으면 `undefined` 다 */
const stripped = (path: string): string | undefined =>
{
    const parts = path.split("/").filter((part) => part !== "" && part !== ".");

    if (path.startsWith("/") || parts.includes(".."))
    {
        throw new UntarError(`아카이브에 쓸 수 없는 경로가 있다: ${path}`);
    }

    return parts.length <= 1 ? undefined : parts.slice(1).join("/");
};

/** tar.gz 를 파일 목록으로 푼다 */
export const untarGz = (bytes: Uint8Array, limit: number): ReadonlyArray<SeedFile> =>
{
    const tar = gunzip(bytes, limit);
    const files: Array<SeedFile> = [];
    let longName: string | undefined;
    let offset = 0;

    while (offset + 512 <= tar.length)
    {
        const block = tar.subarray(offset, offset + 512);

        if (block.every((byte) => byte === 0))
        {
            break;
        }

        const size = octal(block, 124, 12);
        const type = String.fromCharCode(block[156] ?? 0);
        const body = tar.subarray(offset + 512, offset + 512 + size);
        const prefix = text(block, 345, 155);
        const name = longName ?? (prefix === "" ? text(block, 0, 100) : `${prefix}/${text(block, 0, 100)}`);

        offset += 512 + Math.ceil(size / 512) * 512;

        if (body.length < size)
        {
            throw new UntarError("아카이브가 중간에 끊겼다");
        }

        if (type === "x" || type === "L")
        {
            longName = type === "x" ? paxPath(body) : text(body, 0, body.length);
            continue;
        }

        longName = undefined;

        if (type !== "0" && type !== "\0" && type !== "7")
        {
            continue;
        }

        const path = stripped(name);

        if (path !== undefined)
        {
            files.push({ path, content: body, ...((octal(block, 100, 8) & 0o111) === 0 ? {} : { executable: true }) });
        }
    }

    return files;
};
