# 마감표

과제와 할 일을 D-day 순서로 보여 주는 일정 게시판과, 2027년 매일 쓰는 일기장입니다.
서버 없이 동작하는 정적 사이트이고 GitHub Pages로 공개됩니다.

## 파일 구조

```
index.html          화면 구조 (일정 #board, 일기 #diary)
css/style.css       디자인. 맨 위 :root의 색·글꼴 토큰만 바꿔도 전체 분위기가 바뀝니다
js/app.js           동작 (게시판, 반복 일정, 잠금 해제, 일기, 백업)
data/tasks.enc.js   과제 목록을 사이트 비밀번호로 암호화한 파일 (공개 저장소에는 이것만 올라감)
sync/sync.mjs       KLMS 캘린더와 메일 할 일을 모아 과제 목록을 만들고 암호화하는 스크립트
```

저장소에 올리지 않는 파일(.gitignore): `sync/config.json`(KLMS 캘린더 주소, 사이트 비밀번호), `data/tasks.js`(암호화 전 목록), `sync/mail.json`.

## 데이터가 저장되는 곳

| 무엇 | 어디 | 공개 여부 |
|---|---|---|
| KLMS·메일 과제 | `data/tasks.enc.js` | 암호문만 공개, 사이트 비밀번호로 열림 |
| 완료 표시, 직접 추가한 일, 일기 | 브라우저 localStorage | 공개 안 됨. 기기마다 따로 저장 |

일기는 브라우저에만 있으니 **일기 화면의 "백업 저장"으로 가끔 파일을 받아 두세요.**

## 동기화

Claude 데스크톱 앱의 예약 작업 "마감표 과제·메일 동기화"가 3시간마다:

1. `node sync/sync.mjs` — KLMS 캘린더 내보내기 주소로 과제를 가져옴 (로그인 불필요)
2. 지메일(두레이에서 전달됨)에서 나에게만 온 메일의 할 일을 골라 `sync/mail.json`에 쓰고 `node sync/sync.mjs --mail sync/mail.json`
3. 바뀐 게 있으면 `data/tasks.enc.js`를 커밋하고 푸시 → GitHub Pages가 몇 분 안에 반영

메일 항목에 `"repeat":"weekly"`를 넣으면 매주 반복 일정이 됩니다(`"until"`로 끝나는 날 지정).

## 사이트 비밀번호 바꾸기

`sync/config.json`의 `sitePassword`만 바꾸고 저장하면 됩니다. 다음 동기화(3시간 안)가 비밀번호가 바뀐 걸 알아채고 다시 암호화해서 올립니다. 바로 반영하려면 `node sync/sync.mjs --encrypt` 후 커밋·푸시하세요. 기기마다 한 번씩 새 비밀번호를 넣어야 합니다.

## 매일 아침 깃허브 갱신

컴퓨터가 꺼져 있어도 매일 새벽 세 번(02:17·04:17·06:17 예약, 깃허브 사정으로 몇 시간 늦을 수 있음) 깃허브 Actions(.github/workflows/morning-klms.yml)가 KLMS 과제를 받아 암호화된 목록을 갱신합니다. 메일 항목은 그대로 둡니다.
저장소 Settings → Secrets에 KLMS_ICAL_URL, SITE_PASSWORD가 들어 있어요. 사이트 비밀번호를 바꾸면 컴퓨터 쪽 동기화가 SITE_PASSWORD 비밀값도 같이 바꿉니다.

