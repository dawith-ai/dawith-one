# Dawith ONE

회계, 영업, 구매, 생산, 물류, 렌탈, 인사, 총무와 메신저, 메일, 전자결재, 업무관리, 포털을 한 프로그램으로 묶은 사내 업무 시스템입니다. **무료 오픈소스이며, 각 회사가 자기 계정이나 서버에 설치해 씁니다. 자료도 그곳의 DB에만 저장됩니다.**

[설치하지 않고 체험하기](https://dawithone.vercel.app) · [설치 안내](https://dawithone.vercel.app/install)

![경영 현황](public/shot.png)

## 설치

| | Cloudflare | 회사 컴퓨터나 서버 |
| --- | --- | --- |
| 필요한 것 | GitHub와 Cloudflare 계정 | Docker 또는 Node.js 22.13 이상 |
| 자료 위치 | 우리 회사의 Cloudflare 계정 | 우리 회사 컴퓨터 |
| 휴대폰과 외부 접속 | 바로 됩니다 | HTTPS 주소를 따로 연결합니다 |
| 비용 | 무료로 시작. 한도를 넘으면 유료 요금제 | 컴퓨터를 켜 두는 비용 |

### Cloudflare에 설치

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dawith-ai/dawith-one)

1. [GitHub](https://github.com/signup)와 [Cloudflare](https://dash.cloudflare.com/sign-up) 계정을 만듭니다.
2. 위 버튼을 누르고 두 계정을 연결합니다. 프로그램이 내 GitHub로 복사되고 DB는 내 Cloudflare 계정에 저절로 만들어집니다. 나머지 칸은 그대로 두고 배포합니다.
3. 배포가 끝나면 나오는 `workers.dev` 주소를 엽니다.
4. **우리 회사 만들기**를 누릅니다. 처음 만드는 사람이 관리자가 되니 주소를 알리기 전에 먼저 만드세요.

무료 요금제는 저장 공간이 계정 합계 5GB, 회사 DB 하나에 1GB입니다. 하루 사용량 한도를 넘으면 다음 날 오전 9시까지 멈출 수 있습니다. [한도](https://developers.cloudflare.com/durable-objects/platform/limits/)와 [요금](https://developers.cloudflare.com/durable-objects/platform/pricing/)은 Cloudflare 문서에서 확인하세요.

명령으로 설치하려면 소스를 내려받아 `npx wrangler deploy`를 실행합니다.

### 회사 컴퓨터나 서버에 설치

```bash
git clone https://github.com/dawith-ai/dawith-one.git
cd dawith-one
docker compose up -d
```

Docker가 없으면 마지막 줄 대신 `npm start`로 켭니다. Node.js 22.13 이상만 있으면 되고 따로 설치할 패키지는 없습니다.

`http://localhost:4300`을 열고 **우리 회사 만들기**를 누릅니다. 이 주소는 설치한 컴퓨터에서만 열립니다. 직원을 초대하기 전에 [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) 같은 도구로 `https://` 주소를 연결하고 `SECURE_COOKIE=1`과 `TRUST_PROXY=1`을 넣어 다시 시작하세요. Docker에서는 같은 폴더의 `.env` 파일에 두 줄로 적고 `docker compose up -d`를 다시 실행합니다.

## 설치한 뒤

1. 회사를 만들면 나오는 **복구 코드**를 적어 둡니다. 다시 보이지 않으며, 관리자가 비밀번호를 잊었을 때 필요합니다.
2. `포털 > 시작 안내`를 위에서부터 따라 합니다. 쓸 업무 고르기, 직원 초대, 거래처·품목, 기초잔액, 첫 견적, 휴대폰 연결, 백업까지 이어지고, 한 일은 저절로 표시됩니다.
3. 직원은 받은 **초대 링크**에서 비밀번호만 정하면 됩니다. 링크는 7일 동안 한 번만 쓸 수 있습니다.
4. 이미 영업 중인 회사는 `회계 > 기초잔액 개시`에 거래처별 받을 돈·줄 돈, 남은 재고, 통장 잔액을 넣습니다. 엑셀에서 붙여 넣을 수 있습니다.
5. 회사 메일로 보내려면 `시스템 > 기능·연동 > 메일 발송 서버`를 설정합니다. 관리자는 `포털 > 내 프로필 설정`에서 2단계 인증을 켜세요.

첫 회사를 만들면 회사 만들기와 체험은 저절로 닫힙니다. 그 뒤에는 초대받은 사람만 들어옵니다.

## 백업

**자료는 설치한 회사만 갖고 있습니다. 만든 쪽에서 대신 되살릴 수 없으니 백업을 꼭 챙기세요.**

- 어디에 설치했든 관리자가 시스템의 백업 화면에서 회사 자료를 내려받을 수 있습니다. 한 달에 한 번 이상 받아 다른 곳에 보관하세요.
- 회사 컴퓨터에 설치하면 DB를 하루에 한 번 자료 폴더의 `backup`에 복사하고 최근 7개를 남깁니다. 자료 폴더는 Node.js로 켰을 때 `data`, Docker에서는 `data` 볼륨입니다. 디스크 고장에 대비해 이 폴더를 통째로 다른 곳에도 복사하세요. 그 안의 `vault.key`를 잃으면 계정금고를 열 수 없습니다.
- Cloudflare에서는 자동 백업이 꺼져 있습니다. 켜는 방법은 [운영 안내](docs/operate.md#자동-백업cloudflare)에 있습니다.

## 업데이트

업데이트하기 전에 백업을 내려받으세요.

- 회사 컴퓨터: `git pull` 뒤 `docker compose up -d --build`, 또는 `npm start`를 다시 실행합니다.
- Cloudflare: 내 GitHub에 복사된 저장소를 내려받아 아래처럼 새 소스를 덮어쓰고 올리면 다시 배포됩니다. `wrangler.jsonc`는 내 설정이라 그대로 둡니다.

```bash
git remote add upstream https://github.com/dawith-ai/dawith-one.git   # 처음 한 번만
git fetch upstream
git checkout upstream/main -- . ':!wrangler.jsonc'
git commit -m "Update Dawith ONE" && git push
```

## 설정

회사 하나가 쓸 때는 그대로 두어도 됩니다. Cloudflare에서는 `wrangler.jsonc`의 `vars`에, 비밀번호와 키는 `npx wrangler secret put 이름`으로 넣습니다. `PORT`, `HOST`, `DATA_DIR`, `BACKUP_DIR`, `TRUST_PROXY`, `MAIL_PRIVATE`, `MAIL_CA`는 회사 컴퓨터에 설치했을 때만 씁니다.

| 환경 변수 | 뜻 | 기본값 |
| --- | --- | --- |
| `PORT`, `HOST` | 접속 주소 | `4300`, `127.0.0.1` |
| `DATA_DIR` | DB와 금고 키를 두는 폴더 | `./data` |
| `VAULT_KEY` | 계정금고 암호화 키(16진수 64자) | 첫 실행 때 저절로 생성 |
| `MAX_FILES_MB` | 회사별 첨부파일 한도(MB) | `1000` |
| `SIGNUP` | 누가 회사를 만들 수 있는지. 비워 두면 첫 회사 하나만, `on`은 누구나, `off`는 아무도 못 만듭니다. `demo`는 체험 회사만 여는 소개용 사이트입니다 | 첫 회사만 |
| `DEMO=off` | 체험 회사 끄기. 첫 회사를 만들면 체험은 저절로 닫힙니다 | 켜짐 |
| `SECURE_COOKIE=1` | HTTPS 전용 쿠키. 외부에 열 때 켜세요 | 꺼짐 |
| `TRUST_PROXY=1` | 앞단 프록시가 넘긴 접속 IP 사용 | 꺼짐 |
| `PUBLIC_URL` | AI 연결에 쓰는 바깥 주소. 프록시가 `Host`를 바꿀 때만 넣으세요 | 접속한 주소 |
| `MAIL_PRIVATE=1` | 사내망에 있는 메일 서버 연결 허용 | 꺼짐 |
| `MAIL_CA` | 메일 서버가 사설 인증서를 쓸 때 믿을 인증서 파일 | 없음 |
| `PLATFORM_SMTP_HOST`, `_PORT`, `_USER`, `_PASS`, `_FROM` | 가입 확인과 비밀번호 재설정 메일을 보낼 서버. 포트는 465, 587, 2525 중 하나이고 `_FROM`이 없으면 `_USER`로 보냅니다 | 없음(메일 기능 꺼짐) |
| `PLATFORM_URL` | 메일에 넣을 접속 주소. 예: `https://erp.example.com` | 없음(메일 기능 꺼짐) |
| `OPS_KEY` | 운영자 화면(`/ops`)을 여는 비밀 키. 32자 이상이어야 열립니다 | 없음(닫힘) |
| `BACKUP_DIR` | 회사별 백업을 따로 둘 폴더. 다른 디스크를 권합니다 | 없음 |

여러 회사 관리, 자동 백업과 복원, 상태 확인, Android 앱 만들기는 [운영 안내](docs/operate.md)에 있습니다.

## PC와 휴대폰

PC는 왼쪽에 업무와 메뉴를 늘 띄웁니다. 폭이 1180px 이하면 같은 메뉴가 서랍으로 들어가고, 820px 이하(휴대폰)에서는 아래쪽 메뉴, 카드 목록, 아래에서 올라오는 등록 창을 씁니다. 첫 화면은 두 기기 모두 오늘 처리할 일부터 보여 줍니다.

자료는 서버 한곳에 있어 어느 기기에서 바꿔도 같습니다. PC의 `포털 > 앱 다운로드`에서 QR을 띄워 휴대폰으로 찍으면 로그인된 채로 열립니다. QR은 3분 동안 한 번만 쓸 수 있고, 새 기기 승인 정책을 켰다면 관리자 승인이 필요합니다. 휴대폰에서는 브라우저의 홈 화면에 추가로 앱처럼 설치합니다.

## 각자 구독하는 AI 연결

직원이 자기 Claude나 ChatGPT 대화창에서 이 시스템의 자료를 묻고 초안을 등록합니다. 비용은 각자의 구독에서 나가며, 이 서버는 직원의 AI 계정이나 API 키를 받지 않습니다.

1. 관리자가 `시스템 > 운영 정책`의 **직원이 자기 Claude·ChatGPT를 연결하기**를 `조회만`이나 `조회와 등록`으로 바꿉니다. 기본은 꺼짐입니다.
2. 직원이 `포털 > 내 AI 연결`에서 주소(`https://<주소>/mcp`)를 복사해 자기 AI의 커넥터 설정에 넣습니다.
3. 로그인하고 허용합니다. 같은 화면에서 끊을 수 있고, 관리자는 모든 연결을 끊을 수 있습니다.

- 직원이 화면에서 볼 수 있는 것만 나갑니다. 개인 급여, 인사 상세, 주주·이사회, 계좌번호, 계정금고, 메일, 결재 문서는 관리자에게도 나가지 않습니다. 손익계산서의 급여 합계처럼 회계 장부에 있는 금액은 회계 권한이 있으면 나갑니다.
- 등록할 수 있는 것은 업무, 일정, 예약, 활동, 리드, 영업기회, 견적, 임시 전표, 구매요청입니다. 수정, 삭제, 승인, 확정은 없습니다.
- 퇴사 처리, 비밀번호 변경, 정책 끄기로 연결이 끊깁니다. 90일 동안 쓰지 않아도 끊깁니다. 성공한 조회와 등록은 활동 로그에 남습니다.
- AI 회사 서버에서 접속하므로 접속 허용 IP는 연결을 허용하는 순간에만 적용됩니다.
- 체험 회사에서는 쓸 수 없습니다.

## 지키는 규칙

- 확정한 전표는 고치거나 지우지 못하고 역분개로만 되돌립니다. 마감한 달에는 기록할 수 없습니다.
- 재고는 입출고 기록으로만 바뀌고, 이동평균 원가가 전표와 함께 남습니다.
- 회사끼리 자료가 섞이지 않습니다. 급여, 금고, 비공개 대화는 관리자 권한과 별도로 보호합니다.
- 감사 로그는 앞 기록과 이어져 있어 중간을 바꾸면 검사에서 드러납니다.

## 구조

| 위치 | 내용 |
| --- | --- |
| `shared/schema.mjs` | 업무 자료 정의. 서버 검증과 화면 양식이 함께 씁니다 |
| `shared/menu.mjs` | 모듈, 메뉴, 운영 정책 |
| `server/ledger.mjs`, `server/domain.mjs` | 전표, 재고, 업무 처리 규칙 |
| `server/reports.mjs` | 장부와 보고서 |
| `server/app.mjs` | HTTP API, 로그인, 권한 |
| `server/push.mjs` | 기기 알림. 깨우는 신호만 보내고 내용은 기기가 서버에서 직접 읽습니다 |
| `public/sw.js`, `public/device.js` | 오프라인 안내, 공유 받기, 알림, 위치 |
| `android/` | Android 앱 |
| `server/mailer.mjs`, `server/smtp.mjs` | 외부 메일 발송. 암호화 연결만 쓰고 실패하면 5번까지 다시 보냅니다 |
| `server/mcp.mjs`, `public/consent.js` | 직원의 Claude·ChatGPT 연결(원격 MCP 서버와 OAuth) |
| `server/start.mjs`, `public/start.js`, `shared/roles.mjs` | 시작 안내, 직원 초대, 휴대폰 연결, 복구 코드, 기초잔액 화면 |
| `server/totp.mjs`, `server/backup.mjs` | 2단계 인증, 백업과 복원 |
| `server/home.mjs` | 회사별 DB, 요청을 보낼 DB 고르기, 회사 옮기기(Cloudflare) |
| `server/ops.mjs`, `public/ops.html`, `public/ops.js` | 운영자 화면, 이용 한도, 자동 백업, 재설정 링크, 상태 확인, 오류 기록 |
| `server/jobs.mjs` | 자동 실행: 반복 업무·전표, 마감 지연 규칙, 예약 상신, 체험 회사 초기화 |
| `server.mjs`, `worker.mjs` | Node와 Cloudflare의 시작 파일 |
| `public/` | 화면(빌드 과정 없음). 설치 안내는 `site.js`에 있습니다 |

`npm test`로 구매·판매·재고실사·역분개·마감 흐름, 권한과 회사 분리, 설치와 가입, 메일 발송, 2단계 인증, 복원을 검사합니다.

## 아직 없는 것과 한계

- **은행·카드·홈택스 직접 연결과 전자신고가 없습니다.** 기관 계약과 인증서가 필요합니다. 내려받은 파일을 올려 처리하고, 은행 이체용 파일은 내려받을 수 있습니다.
- **외부에서 온 메일은 받지 않습니다.** 보내기만 되며, 답장은 보낸 직원의 이메일로 갑니다.
- **화면 안의 AI 명령은 정해진 문장 규칙으로 동작합니다.** 언어 모델은 위의 각자 구독 연결로 씁니다.
- AI 연결은 Claude Code 프로그램의 접속과 모의 로그인으로 확인했습니다. claude.ai와 ChatGPT의 실제 계정으로는 확인하지 않았습니다.
- 회사 계정으로 한 번에 로그인하는 SSO(OIDC, SAML, SCIM)가 없습니다.
- 외부인을 채팅에 초대할 수 없고, RSS 구독, 방 문서, 대화 자동 규칙이 없습니다.
- 4대보험 자료는 표로 내려받습니다. 공단 전산 제출 서식과는 다릅니다.
- Windows 설치 파일이 없습니다. PC에서는 브라우저의 앱 설치를 씁니다.
- 회의 받아쓰기는 브라우저 기능을 씁니다. 켜면 음성이 브라우저 회사로 전달될 수 있어 기본은 꺼짐입니다.
- 정책은 실제로 동작하는 항목만 두었습니다. 연차 80% 출근율 판정, 단시간 근로자 연차 비례, 회계연도 시작월, 재고 실사법, K-IFRS 전환, 더존식 화면과 계정 코드는 없습니다.
- 회계의 결의서 검토, 감사 자료 묶음, 자본변동표, 옮겨 오기 도우미와 결재 전결규정 자동 작성, 영업 코치, 전략 지도, 포털 홈 꾸미기는 아직 없습니다.
- Cloudflare에서는 예약 전송과 다시 알림은 10분마다 확인하므로 그만큼 늦을 수 있습니다.

급여, 소득세, 퇴직금, 부가세, 법인세는 **추정값**입니다. 요율과 최저임금은 2026년 값으로 넣어 두었으니 고시와 비교한 뒤 쓰고, 신고 전에는 세무사나 노무사의 확인을 받으세요.

## 라이선스

[MIT](LICENSE). 누구나 무료로 쓰고, 고치고, 나눌 수 있습니다. 프로그램은 있는 그대로 제공하며 보증하지 않습니다. PC 화면 글꼴 Pretendard는 [SIL OFL 1.1](public/fonts/OFL.txt)을 따릅니다.
