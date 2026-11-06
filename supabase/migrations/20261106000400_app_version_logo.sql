-- 판의 로고(묶음의 plugin.json 이 가리키는 그림 한 장, 256KB 까지). { contentType, base64 } 이고 스토어의 앱 탭과 설치한 앱이 그린다.

alter table os.app_version add column logo jsonb;
