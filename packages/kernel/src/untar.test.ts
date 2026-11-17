import { gzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { untarGz, UntarError } from "./untar";

/**
 * tar.gz 를 메모리에서 풀기(2026-11-08). 서버에 `tar` 가 없을 수 있어 바깥 명령을 호출하지 않는다. 시스템 tar 로 지은 아카이브는
 * `repository-seed.test.ts` 가 가짜 깃허브로 확인한다. 여기서는 헤더를 손으로 지어 pax · 링크 · 위험한 경로를 확인한다.
 */
const encoder = new TextEncoder();

interface Entry
{
    readonly name: string;
    readonly type?: string;
    readonly body?: string;
    readonly mode?: number;
    readonly prefix?: string;
}

const header = (entry: Entry, size: number): Uint8Array =>
{
    const block = new Uint8Array(512);
    const put = (start: number, value: string): void => block.set(encoder.encode(value), start);

    put(0, entry.name.slice(0, 100));
    put(100, `${(entry.mode ?? 0o644).toString(8).padStart(7, "0")}\0`);
    put(124, `${size.toString(8).padStart(11, "0")}\0`);
    put(156, entry.type ?? "0");
    put(257, "ustar\0");
    put(345, entry.prefix ?? "");

    return block;
};

const pax = (path: string): string =>
{
    const record = (length: number): string => `${length} path=${path}\n`;
    let length = encoder.encode(record(0)).length;

    // ⚠ 길이 칸이 자기 자릿수까지 센다
    while (encoder.encode(record(length)).length !== length)
    {
        length = encoder.encode(record(length)).length;
    }

    return record(length);
};

const tarGz = (entries: ReadonlyArray<Entry>): Uint8Array =>
{
    const blocks = entries.flatMap((entry) =>
    {
        const body = encoder.encode(entry.body ?? "");
        const padded = new Uint8Array(Math.ceil(body.length / 512) * 512);

        padded.set(body);

        return [header(entry, body.length), padded];
    });

    return gzipSync(Buffer.concat([...blocks, new Uint8Array(1024)]));
};

const top = "pax-humana-web-c0ffee0";

describe("tar.gz 를 메모리에서 풀기", () =>
{
    it("맨 위 폴더를 제거하고, pax 와 GNU 의 긴 경로를 읽으며, 실행 비트를 지킨다", () =>
    {
        const deep = `${top}/${"깊은/".repeat(30)}끝.txt`;
        const files = untarGz(tarGz([
            { name: "pax_global_header", type: "g", body: "52 comment=c0ffee0000000000000000000000000000000000\n" },
            { name: `${top}/`, type: "5" },
            { name: `${top}/README.md`, body: "# 웹\n" },
            { name: "dev.sh", prefix: `${top}/scripts`, body: "#!/bin/sh\n", mode: 0o755 },
            { name: "PaxHeader", type: "x", body: pax(deep) },
            { name: deep.slice(0, 100), body: "깊다\n" },
            { name: "././@LongLink", type: "L", body: `${top}/${"long-".repeat(30)}name.txt\0` },
            { name: "잘린 이름", body: "길다\n" },
        ]), 1024 * 1024);

        expect(files.map((file) => file.path)).toEqual(["README.md", "scripts/dev.sh", `${"깊은/".repeat(30)}끝.txt`, `${"long-".repeat(30)}name.txt`]);
        expect(files.map((file) => new TextDecoder().decode(file.content))).toEqual(["# 웹\n", "#!/bin/sh\n", "깊다\n", "길다\n"]);
        expect(files.map((file) => file.executable === true)).toEqual([false, true, false, false]);
    });

    it("링크와 폴더는 꺼내지 않고, 절대 경로나 .. 이 든 아카이브는 통째로 거절한다", () =>
    {
        expect(untarGz(tarGz([{ name: `${top}/link`, type: "2" }, { name: `${top}/hard`, type: "1" }, { name: `${top}/dir/`, type: "5" }]), 64 * 1024)).toEqual([]);
        expect(() => untarGz(tarGz([{ name: `${top}/../../etc/passwd`, body: "x" }]), 64 * 1024)).toThrow(UntarError);
        expect(() => untarGz(tarGz([{ name: "/etc/passwd", body: "x" }]), 64 * 1024)).toThrow(UntarError);
    });

    it("풀린 크기가 끝을 넘으면 던진다", () =>
    {
        expect(() => untarGz(tarGz([{ name: `${top}/big.txt`, body: "a".repeat(64 * 1024) }]), 16 * 1024)).toThrow(UntarError);
    });
});
