/**
 * Store 포트 가운데 지울 바이트의 대기열(2026-11-23, `docs/decisions/2026-11-20-팀을-걷고-사람마다-기본-프로젝트를-둔다.md` 「2단계」). `Store` 가 이 포트를 함께 든다.
 *
 * DB 의 줄을 지워도 바이트 저장소의 객체는 남는다. 마이그레이션의 SQL 은 바이트 저장소에 닿지 못하므로, 지운 버전이 가리키던 객체 키를 이 대기열에 남기고
 * 커널이 서버가 뜰 때 바이트 저장소에서 지운 뒤 대기열에서 뺀다(`packages/kernel` 의 `sweepBytes`). 처음 채운 것은 팀 공간의 바이트다(`20261123001000`).
 *
 * ⚠ 줄은 (조직, 키)마다 하나다. 다시 넣어도 처음 넣은 때가 남는다. 키는 바이트 저장소의 객체 키(`driveObjectKey`)이고 DB 는 그 뜻을 모른다.
 * ⚠ **읽을 때 그 조직의 지금 파일이나 버전이 아직 그 키를 가리키는지(`inUse`)를 함께 싣는다**(보안 리뷰 2026-11-23). 바이트를 지우는 일은 되돌릴 수 없으므로,
 *    넣는 쪽을 믿지 않고 커널이 지우기 전에 이 표시와 키의 꼴 · 조직을 다시 본다.
 */
export interface ByteSweepStore
{
    /** 지울 바이트의 키를 넣는다. 이미 든 키는 넘긴다 */
    queueByteSweep(tenantId: string, keys: ReadonlyArray<string>, now: string): Promise<void>;
    /** 그 조직의 대기열. 먼저 넣은 것부터 `limit` 개까지이고, 때가 같으면 키의 차례다 */
    listByteSweep(tenantId: string, limit: number): Promise<ReadonlyArray<QueuedSweep>>;
    /** 대기열에서 뺀다(지운 키 · 지우지 않기로 한 키). 뺀 수를 돌려준다 */
    clearByteSweep(tenantId: string, keys: ReadonlyArray<string>): Promise<number>;
}

/** 대기열에서 읽은 키 하나 */
export interface QueuedSweep
{
    readonly key: string;
    /** 그 조직의 지금 파일이나 버전이 아직 이 키를 가리키는가. 가리키면 바이트를 지우지 않는다 */
    readonly inUse: boolean;
}

/** 대기열의 한 줄. 메모리 · 파일 DB 가 든다 */
export interface QueuedByte
{
    readonly tenantId: string;
    readonly key: string;
    readonly queuedAt: string;
}
