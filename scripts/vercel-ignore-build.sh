#!/bin/sh
# Vercel 의 Ignored Build Step 이 부른다. 넘겨받은 앱의 build 입력이 지난 배포 뒤로 바뀌었으면 빌드하고(1),
# 바뀌지 않았으면 건너뛴다(0). 부르는 쪽은 각 앱의 vercel.json 이고 인자는 패키지 이름 하나다.
#
# 판정은 `turbo query affected` 가 한다. 루트 turbo.json 의 `affectedUsingTaskInputs` 가 켜져 있어서 테스트 파일과
# 마이그레이션처럼 build 입력에 없는 파일만 바뀐 커밋은 영향 없음으로 나온다.
#
# ⚠ **모르면 빌드한다.** Vercel 은 0 과 1 밖의 종료 코드를 배포 실패로 적는다. turbo 가 기준 커밋을 찾지 못해
#    2 로 끝나면 배포가 빨강이 되므로, 0 이 아닌 결과는 전부 1 로 바꾼다.
# ⚠ **기준 커밋이 비면 빌드한다.** `VERCEL_GIT_PREVIOUS_SHA` 는 그 브랜치에서 마지막으로 성공한 배포의 커밋이라
#    브랜치의 첫 배포나 앞선 배포가 취소된 뒤에는 비어 있다.
# ⚠ **같은 커밋을 다시 배포하면 빌드한다.** 기준 커밋과 이번 커밋이 같다는 것은 새 푸시가 아니라 재배포라는
#    뜻이다. env 를 바꾸고 다시 빌드하는 것이 그 경우인데, env 는 build 입력이 아니라서 turbo 는 늘 「바뀌지
#    않았다」고 답한다. 일부러 부른 재배포를 건너뛰면 넣은 값이 빌드에 닿지 않는다. 이 판정은 브랜치 판정보다
#    먼저 해서, 기능 브랜치라도 손으로 다시 돌린 배포는 빌드한다.
# ⚠ **릴리스 브랜치(main)가 아닌 브랜치는 빌드하지 않는다**. 기능 브랜치의 프리뷰는 DB 가 붙지 않아 확인에 쓸 수
#    없고, 빌드가 되는지는 PR 전에 `npm run pr:check` 의 `vercel build` 가 로컬에서 같은 파이프라인으로 본다. 특정 PR 의
#    프리뷰가 필요하면 Vercel 에서 그 배포를 손으로 다시 돌린다. 같은 커밋의 재배포라 위 판정에 걸려 빌드한다.
#    브랜치 이름이 비어 있을 때도 건너뛴다. 「모르면 빌드한다」와 반대인데, 기능 브랜치를 막는 쪽이 닫힌 쪽이라서다.
#    같은 판정을 따로 적은 파일(컨테이너 앱의 ignore 스크립트 등)이 있으면 함께 고친다.
set -u

package="$1"

if [ -n "${VERCEL_GIT_PREVIOUS_SHA:-}" ] && [ "$VERCEL_GIT_PREVIOUS_SHA" = "${VERCEL_GIT_COMMIT_SHA:-}" ]; then
    echo "같은 커밋을 다시 배포하므로 빌드합니다: $package"
    exit 1
fi

case "${VERCEL_GIT_COMMIT_REF:-}" in
    main) ;;
    *)
        echo "기능 브랜치(${VERCEL_GIT_COMMIT_REF:-?})는 빌드하지 않습니다: $package"
        exit 0
        ;;
esac

if [ -z "${VERCEL_GIT_PREVIOUS_SHA:-}" ]; then
    echo "기준 커밋이 없어 빌드합니다: $package"
    exit 1
fi

if npx -y turbo@2.11.5 query affected --base="$VERCEL_GIT_PREVIOUS_SHA" --tasks build --packages "$package" --exit-code; then
    echo "build 입력이 바뀌지 않아 건너뜁니다: $package"
    exit 0
fi

echo "build 입력이 바뀌었거나 판정하지 못해 빌드합니다: $package"
exit 1
