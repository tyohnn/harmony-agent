/**
 * VNC(RFB 3.8)의 클라이언트 → 서버 바이트를 메시지 하나씩 나눠 읽는 거르개(2026-11-23). 데스크톱 문지기(`desktop-bridge.ts`)가 쓴다.
 *
 * ⚠ **보기만 하는 연결은 키보드 · 마우스 · 클립보드 · 화면 크기 바꾸기를 넘기지 않는다**(사람의 결정: 보는 사람은 보기만, 조작은 그 세션의 실행 주체만).
 *    화면을 달라는 요청과 인코딩 · 픽셀 형식 설정은 넘긴다.
 * ⚠ **모르는 메시지는 닫는다.** 길이를 모르는 메시지를 넘기면 그 뒤의 경계를 잃어 거르기가 깨진다.
 * ⚠ **손잡기는 RFB 3.8 과 보안 없음(None, `x11vnc -nopw`)만 받고 바이트를 확인한다.** 클라이언트의 판 12바이트가 정확히 `RFB 003.008\n` 이고
 *    보안 종류가 1 이어야 하며 그다음 ClientInit 1바이트다. 다른 판(3.3 은 보안 종류를 보내지 않는다)으로 경계를 한 바이트 어긋내 입력을 넘기지 못하게
 *    다르면 닫는다(보안 리뷰 2026-11-23).
 *    샌드박스의 VNC 는 `127.0.0.1` 에서만 듣고 문지기가 보기 키를 확인하므로 VNC 의 비밀번호는 두지 않는다.
 */

/** 받는 판 하나와 보안 종류 None */
const VERSION = Buffer.from("RFB 003.008\n");

const SECURITY_NONE = 1;

/** 클라이언트가 보내는 손잡기의 길이(판 12 · 보안 종류 1 · ClientInit 1) */
const HANDSHAKE_BYTES = VERSION.length + 2;

/** 손잡기의 앞에서부터 `at` 번째 바이트가 받을 수 있는 값인지. ClientInit(공유 여부)은 무엇이든 받는다 */
const handshakeByteOk = (at: number, byte: number): boolean =>
    at < VERSION.length ? VERSION[at] === byte : at === VERSION.length ? byte === SECURITY_NONE : true;

/** 클립보드 글의 상한. 다 올 때까지 들고 있는 메시지라 상한이 없으면 문지기의 메모리를 채울 수 있다(규약 리뷰 2026-11-23) */
const MAX_CUT_TEXT = 1024 * 1024;

/** 키보드(4) · 마우스(5) · 클립보드(6) */
const INPUT_TYPES: ReadonlySet<number> = new Set([4, 5, 6]);

/** 보기만 하는 연결이 넘기지 않는 것: 입력과 화면 크기 바꾸기(251) · xvp(250) */
const CONTROL_TYPES: ReadonlySet<number> = new Set([4, 5, 6, 250, 251]);

/** 메시지의 길이. 아직 다 오지 않아 모르면 `undefined`, 모르는 종류면 `null` */
const messageLength = (buffer: Buffer): number | undefined | null =>
{
    const type = buffer[0];

    switch (type)
    {
        case 0: // SetPixelFormat
            return 20;
        case 2: // SetEncodings
            return buffer.length < 4 ? undefined : 4 + 4 * buffer.readUInt16BE(2);
        case 3: // FramebufferUpdateRequest
            return 10;
        case 4: // KeyEvent
            return 8;
        case 5: // PointerEvent
            return 6;
        case 6: // ClientCutText. 길이를 다 받을 때까지 들고 있으므로 상한을 넘으면 닫는다
        {
            const length = buffer.length < 8 ? undefined : buffer.readUInt32BE(4);

            return length === undefined ? undefined : length > MAX_CUT_TEXT ? null : 8 + length;
        }
        case 150: // EnableContinuousUpdates
            return 10;
        case 248: // ClientFence
            return buffer.length < 9 ? undefined : 9 + (buffer[8] ?? 0);
        case 250: // xvp
            return 4;
        case 251: // SetDesktopSize
            return buffer.length < 7 ? undefined : 8 + 16 * (buffer[6] ?? 0);
        default:
            return null;
    }
};

export interface RfbChunk
{
    /** 서버로 넘길 바이트 */
    readonly forward: Buffer;
    /** 사람의 입력(키보드 · 마우스 · 클립보드)을 넘겼는지. 문지기가 유휴 시간을 되돌린다 */
    readonly input: boolean;
    /** 모르는 메시지를 만났다. 문지기는 연결을 닫는다 */
    readonly broken: boolean;
}

/** 연결 하나의 거르개. 받은 조각을 차례로 넣으면 넘길 바이트를 돌려준다. 다 오지 않은 메시지는 다음 조각까지 들고 있다 */
export const rfbClientFilter = (options: { readonly control: boolean }): ((chunk: Buffer) => RfbChunk) =>
{
    let pending = Buffer.alloc(0);
    let handshake = HANDSHAKE_BYTES;
    let broken = false;

    return (chunk) =>
    {
        if (broken)
        {
            return { forward: Buffer.alloc(0), input: false, broken: true };
        }

        pending = Buffer.concat([pending, chunk]);

        const out: Array<Buffer> = [];
        let input = false;

        if (handshake > 0)
        {
            const taken = pending.subarray(0, handshake);
            const offset = HANDSHAKE_BYTES - handshake;

            if (!taken.every((byte, index) => handshakeByteOk(offset + index, byte)))
            {
                broken = true;
                pending = Buffer.alloc(0);

                return { forward: Buffer.alloc(0), input: false, broken: true };
            }

            out.push(taken);
            handshake -= taken.length;
            pending = pending.subarray(taken.length);
        }

        while (handshake === 0 && pending.length > 0)
        {
            const length = messageLength(pending);

            if (length === null)
            {
                broken = true;
                pending = Buffer.alloc(0);

                return { forward: Buffer.concat(out), input, broken: true };
            }

            if (length === undefined || pending.length < length)
            {
                break;
            }

            const message = pending.subarray(0, length);
            const type = message[0] ?? -1;

            pending = pending.subarray(length);

            if (!options.control && CONTROL_TYPES.has(type))
            {
                continue;
            }

            input ||= INPUT_TYPES.has(type);
            out.push(message);
        }

        return { forward: Buffer.concat(out), input, broken: false };
    };
};
