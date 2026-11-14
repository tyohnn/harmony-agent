import type { LinkPreference, NewLinkPreference } from "@os-playground/apps";

/**
 * Store 포트 가운데 드라이브 링크의 「항상 이 앱으로 열기」(2026-11-06). 조직 하나 · 사람 하나 · 키(주소의 호스트) 하나에 한 줄이다. `Store` 가
 * 이 포트를 함께 든다.
 *
 * ⚠ 사람은 그 조직의 사람이어야 한다. 아니면 적지 않고 `undefined` 를 돌려준다(Postgres 는 외래 키가 지킨다).
 * ⚠ 앱 번호는 설치한 앱의 외래 키가 아니다. 앱을 삭제하거나 동의를 거두면 그 줄은 남지만, 열 앱을 선택할 때 열 수 있는 앱 가운데 없으므로 다시 선택하게 한다.
 */
export interface LinkPreferenceStore
{
    /** 다시 적으면 처음 적은 때는 두고 앱과 고친 때만 바꾼다 */
    saveLinkPreference(tenantId: string, preference: NewLinkPreference): Promise<LinkPreference | undefined>;
    getLinkPreference(tenantId: string, userId: string, key: string): Promise<LinkPreference | undefined>;
    /** 그 사람의 기억을 처음 적은 때 차례로 나열한다. 관리 화면(「기본 앱」)의 재료다 */
    listLinkPreferences(tenantId: string, userId: string): Promise<ReadonlyArray<LinkPreference>>;
    /** 「다른 앱으로 열기」가 삭제한다. 삭제한 줄이 있었으면 `true` 다 */
    deleteLinkPreference(tenantId: string, userId: string, key: string): Promise<boolean>;
}
