import { describe, expect, it } from "vitest";

import { rfbClientFilter } from "./rfb-filter";

/** 클라이언트의 손잡기: 판(RFB 003.008) · 보안 종류 None(1) · ClientInit(공유 1) */
const handshake = Buffer.concat([Buffer.from("RFB 003.008\n"), Buffer.from([1, 1])]);

const key = Buffer.from([4, 1, 0, 0, 0, 0, 0, 0x61]);
const pointer = Buffer.from([5, 1, 0, 10, 0, 20]);
const clipboard = Buffer.concat([Buffer.from([6, 0, 0, 0, 0, 0, 0, 2]), Buffer.from("hi")]);
const updateRequest = Buffer.from([3, 1, 0, 0, 0, 0, 5, 0, 3, 32]);
const encodings = Buffer.from([2, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 7]);

describe("VNC 입력 거르개", () =>
{
    it("보기만 하는 연결은 키보드 · 마우스 · 클립보드 입력을 VNC 로 넘기지 않고 손잡기와 화면 요청은 넘긴다", () =>
    {
        const filter = rfbClientFilter({ control: false });
        const out = filter(Buffer.concat([handshake, encodings, key, updateRequest, pointer, clipboard]));

        expect(out.forward).toEqual(Buffer.concat([handshake, encodings, updateRequest]));
        expect(out.input).toBe(false);
        expect(out.broken).toBe(false);
    });

    it("조작하는 연결은 모두 그대로 넘기고, 키보드 · 마우스 입력이 있었음을 알린다", () =>
    {
        const filter = rfbClientFilter({ control: true });
        const all = Buffer.concat([handshake, key, pointer]);

        expect(filter(all)).toEqual({ forward: all, input: true, broken: false });
    });

    it("화면을 달라는 요청만으로는 입력으로 세지 않는다 — 유휴 시간을 되돌리지 않게", () =>
    {
        const filter = rfbClientFilter({ control: true });

        filter(handshake);

        expect(filter(updateRequest).input).toBe(false);
    });

    it("메시지가 조각으로 나뉘어 와도 경계를 지켜 거른다", () =>
    {
        const filter = rfbClientFilter({ control: false });
        const stream = Buffer.concat([handshake, key, updateRequest]);
        const parts = [stream.subarray(0, 5), stream.subarray(5, 17), stream.subarray(17, 25), stream.subarray(25)];
        const forwarded = Buffer.concat(parts.map((part) => filter(part).forward));

        expect(forwarded).toEqual(Buffer.concat([handshake, updateRequest]));
    });

    it("모르는 메시지를 만나면 거기서 멈추고 깨졌다고 알린다 — 경계를 잃은 채 넘기지 않게", () =>
    {
        const filter = rfbClientFilter({ control: true });
        const out = filter(Buffer.concat([handshake, Buffer.from([99, 0, 0]), key]));

        expect(out.forward).toEqual(handshake);
        expect(out.broken).toBe(true);
        expect(filter(key).forward.length).toBe(0);
    });
});
