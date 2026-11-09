-- 리뷰 초안의 리뷰 계정(7c-3, ChatGPT 의 「Reviewer credentials」와 같다). 저장하면 남고, 낼 때 제출 번호에 묶어 다시 봉인한다.
--
-- ⚠ sealed_account 는 커널이 KERNEL_VAULT_KEY 로 봉인한 글이다(문맥은 판 번호). 장부는 풀지 않고, 화면에는 비밀번호 없이 저장됐는지만 보인다.
-- ⚠ 표의 RLS 는 20261108007000 그대로 모두 거절이다. 서버(커널)만 service_role 로 읽고 쓴다.

alter table os.app_review_draft add column sealed_account text;
