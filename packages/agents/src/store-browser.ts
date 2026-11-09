/**
 * 장부의 포트 가운데 사람의 브라우저(확장, 2026-11-09). `Store` 가 이 포트를 함께 든다
 * (`docs/decisions/2026-11-09-사람이-앉아-있을-때는-그-사람의-브라우저를-확장으로-잇는다.md`).
 *
 * ⚠ **잇기 열쇠는 사람 하나의 것이고 조직에 묶이지 않는다.** 같은 사람이 조직을 바꿔도 같은 브라우저다. 열쇠의 원문은 적지 않고 SHA-256 해시만 적는다.
 * ⚠ **명령은 조직의 것이다.** 명령을 낸 세션의 조직으로 적고, 조직으로 읽는다. 확장은 열쇠로만 꺼내고(`takeBrowserCommand`), 그 열쇠의 명령만 받는다.
 * ⚠ 장부는 적고 읽기만 한다. 누가 어느 브라우저를 쓰는지는 도메인의 `browserTarget` 이, 열쇠를 확인하는 일은 커널이 한다.
 */
export interface BrowserLink
{
    readonly id: string;
    readonly userId: string;
    /** 사람이 붙인 이름(「회사 노트북」) */
    readonly label: string;
    readonly tokenHash: string;
    readonly createdAt: string;
    /** 확장이 마지막으로 물은 때 */
    readonly lastSeenAt?: string;
    readonly revokedAt?: string;
}

export type BrowserCommandStatus = "pending" | "taken" | "done" | "expired";

/** 시스템 도구가 그 사람의 확장에 낸 명령 하나 */
export interface BrowserCommand
{
    readonly id: string;
    readonly tenantId: string;
    readonly sessionId: string;
    readonly userId: string;
    readonly linkId: string;
    /** 도구의 이름(`open` · `snapshot` · `click` · `type` · `screenshot` · `tabs`) */
    readonly kind: string;
    readonly input: Readonly<Record<string, unknown>>;
    readonly status: BrowserCommandStatus;
    readonly result?: Readonly<Record<string, unknown>>;
    readonly createdAt: string;
    readonly takenAt?: string;
    readonly finishedAt?: string;
    /** 이때까지 답이 없으면 끝난 것으로 본다 */
    readonly expiresAt: string;
}

/** 사람이 「항상 허용」한 호스트 */
export interface BrowserHostGrant
{
    readonly userId: string;
    readonly host: string;
    readonly createdAt: string;
}

export interface BrowserStore
{
    /** 잇기 열쇠를 적는다. 같은 해시가 이미 있으면 적지 않고 `undefined` 를 돌려준다 */
    addBrowserLink(link: BrowserLink): Promise<BrowserLink | undefined>;
    /** 그 사람의 열쇠. 만든 차례로, 거둔 것도 싣는다 */
    listBrowserLinks(userId: string): Promise<ReadonlyArray<BrowserLink>>;
    /** 해시로 열쇠를 찾는다. 거둔 열쇠도 돌려주고 판정은 부른 쪽이 한다 */
    browserLinkByHash(tokenHash: string): Promise<BrowserLink | undefined>;
    /** 확장이 물은 때를 적는다 */
    touchBrowserLink(linkId: string, now: string): Promise<void>;
    /** 그 사람의 열쇠를 거둔다. 그 사람의 것이 아니거나 이미 거뒀으면 `false` */
    revokeBrowserLink(userId: string, linkId: string, now: string): Promise<boolean>;

    /** 명령을 적는다. 그 세션이 명령의 조직 것이 아니면 적지 않고 `false` 를 돌려준다 */
    addBrowserCommand(command: BrowserCommand): Promise<boolean>;
    /**
     * 그 열쇠의 기다리는 명령 가운데 가장 오래된 하나를 꺼내 `taken` 으로 적는다. 때가 지난 명령은 꺼내지 않는다.
     * ⚠ 두 요청이 함께 꺼내도 명령 하나는 한 번만 나간다.
     */
    takeBrowserCommand(linkId: string, now: string): Promise<BrowserCommand | undefined>;
    getBrowserCommand(tenantId: string, commandId: string): Promise<BrowserCommand | undefined>;
    /** 꺼낸 명령에 답을 적는다. 그 열쇠가 꺼낸 `taken` 명령일 때만 적고 `true` 를 돌려준다. 두 번째 답은 `false` 다 */
    finishBrowserCommand(linkId: string, commandId: string, result: Readonly<Record<string, unknown>>, now: string): Promise<boolean>;
    /** 아직 답이 없는 명령을 끝난 것으로 적는다. 이미 답이 있으면 `false` */
    expireBrowserCommand(tenantId: string, commandId: string, now: string): Promise<boolean>;

    /** 그 사람이 「항상 허용」한 호스트를 적는다. 이미 있으면 그대로 둔다 */
    rememberBrowserHost(userId: string, host: string, now: string): Promise<void>;
    listBrowserHosts(userId: string): Promise<ReadonlyArray<BrowserHostGrant>>;
}
