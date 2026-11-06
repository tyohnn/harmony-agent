-- 커넥터의 로고(창의 정적 파일 경로, `/connector-logos/<이름>.svg`). 운영 카탈로그만 채우고 개발자의 커넥터는 비어 있다.

alter table os.connector add column logo text;
