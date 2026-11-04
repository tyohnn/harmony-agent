---
paths:
  - "apps/*/src/**"
  - "packages/*/src/**"
  - "scripts/**"
---

# 파일 길이

새 파일은 500줄까지입니다. 이미 500줄을 넘은 파일은 `packages/shared/scripts/size-baseline.json` 이 그 줄 수를 들고 있고,
그보다 길어지면 `turbo test` 의 `check:size` 가 실패합니다. 파일을 고친 직후에는 훅(`.claude/hooks/report-size.mjs`)이 줄 수를 알려 줍니다.

- **장부에 오른 파일에 기능을 더하려면 먼저 나눕니다.** 나누는 커밋(`refactor`)을 따로 내고 그다음에 기능 커밋을 냅니다.
  둘을 한 커밋에 섞으면 리뷰어가 옮긴 줄과 바뀐 줄을 가리지 못합니다.
- **앱 유스케이스는 화면 하나에 파일 하나입니다.** `usecases/noteDetail.ts` · `home.ts` 처럼 나누고, 한 도메인의 화면이 늘면
  `usecases/<도메인>/` 폴더로 묶어 여러 화면이 함께 쓰는 조립을 그 안의 `shared.ts` 에 둡니다.
- 나눠서 줄었으면 `npm run check:size -w @os-playground/shared -- --write` 로 장부를 깎아 같은 커밋에 넣습니다. 장부를 늘리는 명령은
  없습니다. 늘려야 할 까닭이 있으면 손으로 고치고 PR 에서 그 까닭을 밝힙니다.
- 큰 파일을 옮기거나 이름만 바꿀 때는 장부의 열쇠를 새 경로로 손으로 고칩니다. 그러지 않으면 옛 경로는 「장부에 남았다」,
  새 경로는 「새 파일 500줄 초과」로 걸립니다.
