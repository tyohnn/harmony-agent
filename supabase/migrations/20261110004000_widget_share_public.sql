-- 앱 화면 공유의 공개 링크(2026-11-10, 3b). 조직 공유에 딸린 스위치이고, 켜면 로그인하지 않은 사람도 그 링크로 복사본을 본다.
--
-- public_token_hash   링크 열쇠의 sha256 해시. 열쇠 자체는 두지 않는다(장부가 새도 열리는 주소가 되지 않는다). 꺼져 있으면 null
-- public_since        공개 링크를 켠 때. 꺼져 있으면 null
--
-- ⚠ 해시는 조직을 넘어 하나다(widget_share_public_hash). 로그인하지 않은 사람의 요청은 해시로 공유와 그 조직을 함께 찾는다.
-- ⚠ 둘은 함께 서고 함께 빠진다(widget_share_public_pair). 다시 켜면 새 해시다. 옛 링크는 살아나지 않는다.
-- ⚠ RLS 는 그대로 모두 거절이다(20261110001000). 표는 서버(커널)만 service_role 로 읽고 쓴다.

alter table os.widget_share
    add column public_token_hash text,
    add column public_since timestamptz,
    add constraint widget_share_public_hash unique (public_token_hash),
    add constraint widget_share_public_pair check ((public_token_hash is null) = (public_since is null)),
    add constraint widget_share_public_hash_nonempty check (public_token_hash <> '');
