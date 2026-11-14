# 할일 메모

터미널에서 할 일을 적고 삭제하는 작은 도구입니다.

## 설치

```
npm instal
```

## 쓰는 법

```
node src/index.js add "우유 사기"
node src/index.js lsit
node src/index.js done 1
```

할 일은 `todos.json` 에 저장됩니다. 파일이 없으면 처음 추가 할 때 만들어 집니다.
