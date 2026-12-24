# 쿠팡 자동화 — DeepSeek Harness 플러그인

[한국어](README.md) | [English](README.en.md)

Windows의 **站斧(ZhanFu) 점포 브라우저**를 이용해 쿠팡에서 상품을 찾고 장바구니와 주문서까지 이동하는 DeepSeek Harness(DSH) 플러그인입니다. Playwright 엔진을 내장하므로 Python이나 별도 브라우저 바이너리는 필요하지 않습니다.

> **안전한 기본값:** 새 설치에서는 **결제하지 않고 주문서에서 멈춥니다.** 실제 주문 생성은 공통설정에서 **주문까지 진행(무통장입금)** 을 직접 켜고 저장한 뒤 실행해야만 일어납니다. 실제 주문은 금전적 결과를 만들 수 있으니 아래 안전 안내를 먼저 읽어 주세요.

> 이 프로젝트는 쿠팡 또는 站斧와 제휴하거나 공식 승인을 받은 프로젝트가 아닙니다. 자동화 사용이 허용되는지와 관련 법령·이용약관 준수 여부는 사용자가 확인해야 합니다.

## 주요 기능

- **단건 자동 진행:** 점포, 키워드, 상품번호, 품목번호, 수량을 입력해 검색 → 품목 선택 → 장바구니 → 주문서 순서로 이동합니다.
- **요청정보 배치:** 표에서 여러 요청을 편집·저장하고 한 번에 실행합니다. 성공한 행은 재실행 대상에서 제외됩니다.
- **매일 예약 실행:** 지정한 시각에 아직 성공하지 않은 요청을 실행합니다. 예약은 기본적으로 꺼져 있습니다.
- **결과·입금 정보:** 실행 결과, 로그, 화면 캡처, 실패 원인과 주문의 무통장입금 계좌 정보를 로컬에 기록합니다. 결과는 CSV로 내려받을 수 있습니다.
- **한국어·영어·중국어 UI:** DSH의 표시 언어를 따릅니다.
- **로컬 우선:** 요청·결과·설정은 이 PC에 저장됩니다. 이 저장소에는 개인 점포 목록이나 실제 주문 데이터가 들어 있지 않습니다.

## 요구 사항

- Windows 10/11
- DeepSeek Harness Desktop `0.3.0-rc.4`에서 확인했습니다. `package.json`의 DSH 호환 범위는 `^0.3.0-rc.4`입니다.
- 站斧 설치 및 쿠팡에 로그인된 점포 브라우저
- 站斧 WebDriver HTTP 모드(기본 포트 `12678`)
- 개발·테스트를 직접 실행할 때는 Node.js 22.5 이상

## 설치

### 주소로 바로 설치 (권장)

복제하거나 압축을 풀 필요 없이 DSH의 **Add plugin** 입력란에 GitHub 주소를 붙여넣으면 설치할 수 있습니다. Git 주소는 `pnpm`이 해석하는 설치 스펙입니다.

1. DSH 왼쪽 사이드바에서 **플러그인(Plugins)** 을 엽니다.
2. **Add plugin**을 누릅니다.
3. 패키지 입력란에 아래 주소를 붙여넣고 **Install**을 누릅니다.

   ```text
   github:ydj317/coupang-automation#v1.9.0
   ```

   특정 버전을 고정하지 않고 `main`의 최신 변경을 따라가려면 `github:ydj317/coupang-automation`을 입력합니다. 재현 가능한 설치를 위해 릴리스 태그를 붙인 주소를 권장합니다.
4. 설치가 끝나면 왼쪽 사이드바에 **쿠팡 자동화**가 나타납니다. 보이지 않으면 해당 플러그인을 활성화한 뒤 DSH를 새로고침합니다.

에이전트에 맡길 때는 `plugin_manager`의 `install_bundle`에 `target: "github:ydj317/coupang-automation#v1.9.0"`을 전달하면 됩니다.

> GitHub 주소 설치는 v1.8.0부터 `pnpm`에서 확인했으며, v1.9.0은 주문서 상태 검증·캡처 폴백 회귀 테스트를 포함합니다.

> **`git`을 찾지 못한다는 오류(`ERR_PNPM_GIT_RESOLVE_FAILED`, `'git' is not recognized`)가 나오면** Git for Windows를 설치하거나, 아래 **Git 없이 tarball로 설치**하는 주소를 대신 입력하세요. `git config`로 SSH 주소를 바꾸는 방법은 이 오류의 해결책이 아닙니다.

### Git 없이 tarball로 설치

Git이 설치되지 않았거나 `git` 명령이 PATH에 없는 PC에서는 **Add plugin** 입력란에 아래 주소를 붙여넣으세요. GitHub Releases에서 npm 패키지 파일을 HTTPS로 직접 받으므로 `git` 실행 파일이 필요하지 않습니다.

```text
https://github.com/ydj317/coupang-automation/releases/download/v1.9.0/local-coupang-automation-1.9.0.tgz
```

`git`을 PATH에서 제거한 환경에서 `pnpm 11.21.0`으로 이 주소의 설치와 1.9.0 코드 포함을 확인했습니다. Git 주소가 아닌 일반 HTTPS 주소이므로 DSH의 **Registry** 선택은 기본값 그대로 두고 설치하면 됩니다.

### 폴더로 설치 (개발·로컬 수정용)

```powershell
git clone https://github.com/ydj317/coupang-automation.git
```

1. DSH를 엽니다.
2. **플러그인(Plugins) → Add plugin** 에서 클론한 폴더(또는 ZIP을 풀었다면 `package.json`이 있는 폴더)를 선택합니다.
3. 설치가 끝나면 왼쪽 사이드바에 **쿠팡 자동화**가 나타납니다. 보이지 않으면 해당 플러그인을 활성화한 뒤 DSH를 새로고침합니다.

소스를 직접 수정할 때는 이 방식을 사용하세요. 에이전트에 맡길 때는 `plugin_manager`의 `install_bundle`에 그 폴더의 절대 경로를 전달하면 됩니다. 별도의 `npm install` 빌드 단계는 없습니다.

업데이트할 때는 클론한 폴더에서 `git pull`을 실행한 뒤 DSH에서 플러그인을 다시 불러오거나 새로고침합니다.

## 쿠팡 자동화를 쓰기 전에

### 1. 站斧를 WebDriver 모드로 실행

站斧가 일반 모드로 켜져 있으면 플러그인이 기본 HTTP 포트에 연결하지 못합니다. 다음 명령으로 WebDriver 모드로 실행할 수 있습니다.

```powershell
& "C:\Program Files\ZhanFu\站斧.exe" --run_type=web_driver --ipc_type=http --httpport=12678
```

플러그인의 **공통설정 → 站斧 연결 → 站斧 다시 켜기** 를 이용할 수도 있습니다. 이 버튼은 **열려 있는 모든 站斧 점포 브라우저를 닫고** WebDriver 모드로 다시 실행하므로 작업 중인 화면이 없는지 먼저 확인하세요. 자동화 실행 중에는 이 버튼이 비활성화됩니다.

站斧 설치 경로가 다르면 **공통설정**에서 `站斧.exe`의 전체 경로를 바꿉니다. 파일 이름은 `站斧.exe`여야 합니다. 포트 기본값은 `12678`입니다.

### 2. 내 점포 목록 준비 (선택이지만 권장)

개인 점포 ID·계정·IP 등이 담긴 목록은 공개 저장소에 포함하지 않았습니다. 이 플러그인은 다음 위치에서 **사용자 본인의 CSV**를 찾습니다.

1. 환경 변수 `COUPANG_STORES_CSV`가 가리키는 절대 경로
2. 그 값이 없으면 `%USERPROFILE%\.dsh\coupang-automation\stores.csv`
   (`COUPANG_RUNS_DIR`를 지정한 경우에는 그 상위 폴더의 `stores.csv`)

`data/stores.example.csv`는 형식만 보여 주는 가상의 예시입니다. 복사해서 본인 점포 정보로 바꾸거나 站斧에서 내려받은 점포 목록을 사용하세요.

```csv
mall_id,mall_name,platform_name,ip_address,mall_account,remark,created_at,updated_at,ip_bound
9000001,demo-store-1,Coupang,,demo-account-1,,2026-01-01,2026-01-01,Y
```

- 필수 열: `mall_id`, `mall_name`
- 선택 열: `platform_name`, `ip_address`, `mall_account`, `ip_bound`, `remark`, `created_at`, `updated_at`
- 열 이름으로 값을 찾으므로 위 예시와 열 순서가 달라도 됩니다.
- CSV는 UTF-8로 저장하세요. BOM이 있어도 읽습니다.
- 파일이 없어도 플러그인은 정상 시작합니다. 이때 **점포 ID를 직접 입력**하면 목록 없이도 실행할 수 있습니다. 점포명 검색을 쓰려면 CSV가 필요합니다.
- 환경 변수를 바꾼 뒤에는 DSH를 다시 시작해야 할 수 있습니다.

**점포 목록 파일은 개인정보일 수 있으므로 절대 Git에 커밋하거나 공유하지 마세요.** `.gitignore`는 저장소 안의 `data/stores.csv`를 제외하도록 되어 있지만, 실제 목록은 가급적 저장소 밖의 기본 경로에 두는 것이 안전합니다.

### 3. 쿠팡 로그인

해당 站斧 점포 브라우저에 쿠팡 로그인이 되어 있어야 합니다. 로그인·본인인증·보안 확인은 자동으로 우회하지 않습니다. 인증 화면이 뜨면 점포 브라우저에서 직접 완료하세요.

## 사용법

1. 왼쪽 사이드바에서 **쿠팡 자동화**를 엽니다.
2. **단건 테스트**에서 점포를 고르거나 점포 ID를 입력합니다.
3. 키워드, 상품번호(4~20자리 숫자), 품목번호(4~20자리 숫자), 수량(1~99)을 입력합니다.
4. **공통설정**에서 실행 옵션을 확인합니다.

| 옵션 | 새 설치 기본값 | 설명 |
| --- | --- | --- |
| 인간형 둘러보기 | 켬 | 검색 결과를 천천히 둘러봅니다. |
| 장바구니 담기 | 켬 | 품목을 장바구니에 담습니다. |
| 구매 화면(주문서)까지 진행 | 켬 | 주문서 화면으로 이동합니다. 결제 버튼은 누르지 않습니다. |
| **주문까지 진행 (무통장입금)** | **끔** | **켜고 저장하면 주문서에서 결제하기를 눌러 실제 주문을 생성합니다.** |
| 빠른 주문 | 켬 | 주문까지 진행할 때만 둘러보기·상세 연출을 줄입니다. |
| 동시 실행 수 | 2 | 요청 배치에서 동시에 실행할 점포 수(1~4)입니다. |

5. **자동 진행 시작**을 누릅니다. 진행 단계와 실시간 로그가 표시되고, 끝나면 결과와 캡처가 나타납니다.

**요청정보** 탭에서는 여러 행을 표로 편집하거나 엑셀(.xlsx)·CSV를 가져와 배치로 실행할 수 있습니다. 템플릿과 실제 열 형식 안내는 화면의 **엑셀 업로드**에서 확인하세요. **매일 자동 실행**은 스위치를 켜야 동작하며, 같은 날 같은 작업을 중복 실행하지 않도록 기록합니다.

## 자동 검증과 자동 복구

v1.9.0부터는 주문서 URL이 열렸다는 것만으로 성공 처리하지 않습니다.

- **주문서 실제 상태 검증:** 화면에 `결제하기` 버튼과 숫자가 포함된 `총 결제금액`이 모두 표시되어야 주문서 진입 성공입니다. `주문을 진행할 수 없습니다` 같은 쿠팡의 차단 안내가 보이면 `CHECKOUT_BLOCKED`로 실패 처리합니다.
- **주문서 자동 복구:** 주문서가 덜 그려졌거나 일시적으로 준비되지 않았으면 페이지를 자동 새로고침해 최대 2회 다시 확인합니다. 그래도 결제 버튼과 금액을 확인하지 못하면 `CHECKOUT_NOT_READY`로 실패 처리하며 성공으로 표시하지 않습니다.
- **기존 단계별 복구:** 로그인 오류 재시도, 오류·차단 페이지 새로고침, 품목 목록 재탐색과 상품 페이지 새로고침, 장바구니·주문서 진입 재시도, 결제 직후 점검 화면에서 신규 주문을 확인한 제한적 재시도가 유지됩니다.
- **화면 캡처 자동 복구:** 웹폰트 로딩 때문에 일반 캡처가 타임아웃되면 Chromium CDP로 직접 캡처해 실행을 계속합니다. 자동 복구 내역은 결과의 `recoveries`와 로그에 기록됩니다.
- **실패 진단:** 실패 시 `error.json`의 `details`에 주문서 상태, 최근 복구 내역, 저장된 캡처 목록을 기록합니다. DSH 세션 알림에는 `error.json` 경로와 진단 요약이 포함됩니다.

이 기능은 **미리 정의된 실행 중 자동 복구**입니다. AI가 플러그인 소스코드를 스스로 고쳐 배포하는 자동 수정은 포함하지 않습니다. 실패 알림을 받은 DSH 에이전트가 원인을 분석해 수정·재실행하는 단계는 사용자의 DSH 권한과 승인 정책을 따릅니다.

## 실제 주문 기능을 켤 때

**주문까지 진행(무통장입금)** 은 새 설치에서 꺼져 있습니다. 이 기능이 필요한 사용자만 다음을 이해하고 직접 켜세요.

- 이 스위치를 켜고 저장한 뒤 자동 진행을 시작하면, 엔진이 주문서에서 **결제하기 버튼을 눌러 실제 주문을 생성**합니다. 단건 실행뿐 아니라 요청정보 배치와 예약 실행에도 같은 설정이 적용됩니다.
- 지원하는 결제수단은 **무통장입금(가상계좌)** 뿐입니다. 카드·쿠페이·계좌이체·송금은 수행하지 않으며, 입금은 사용자가 직접 해야 합니다.
- 주문 성공 후 표시되는 은행, 계좌번호, 예금주, 금액, 입금기한을 확인하고 기한 안에 직접 입금하세요. 이미 주문이 생성되었을 수 있으니 성공 후 같은 요청을 반복 실행하지 마세요.
- 상품·옵션·수량·가격·배송지·결제수단은 쿠팡 화면을 기준으로 합니다. 입력한 상품번호와 품목번호가 맞는지, 실제 금액이 예상과 같은지 미리 확인하세요.
- 쿠팡 화면 구조가 바뀌거나 로그인·결제 확인에 실패하면 자동화가 멈출 수 있습니다. 실패 시에는 결제 단계로 넘어가지 말고 로그와 화면 캡처를 확인하세요.
- 자동 구매가 허용되지 않는 계정·지역·용도도 있을 수 있습니다. 적용되는 약관과 법령을 확인하고 본인 책임하에 사용하세요.

## 데이터와 개인정보

기본 데이터 폴더는 `%USERPROFILE%\.dsh\coupang-automation`입니다. `COUPANG_RUNS_DIR`를 지정하면 실행 기록은 그 폴더 아래에, 나머지 데이터는 그 상위 폴더에 저장됩니다. `COUPANG_DB_FILE`로 SQLite 파일 경로를 바꿀 수 있습니다.

| 경로 | 내용 |
| --- | --- |
| `stores.csv` | 선택 사항인 사용자 점포 목록 |
| `coupang.db` | 요청정보와 실행 결과(주문번호·입금 계좌 등 포함 가능) |
| `settings.json`, `plan.json` | 저장한 공통설정과 예약 설정 |
| `runs/<실행ID>/` | 실행 로그, 설정, 결과 JSON, 화면 캡처 PNG |
| `logs/zhanfu-restart.log` | 站斧 재시작 진단 로그 |

- **실행 로그·캡처·DB에는 주문번호, 입금 계좌, 배송지, 로그인된 화면 내용 등 민감한 정보가 들어갈 수 있습니다.** 공개 이슈, 스크린샷, ZIP 등에 그대로 첨부하지 마세요.
- 플러그인은 별도의 분석·광고 서버로 데이터를 보내지 않습니다. 站斧 로컬 API와 쿠팡 웹페이지, 그리고 DSH가 제공하는 로컬 기능을 사용합니다.
- 실행이 실패하면 플러그인은 원인 확인을 돕기 위해 실행 ID, 점포, 단계, 오류 메시지·힌트, 로그 경로, 캡처 폴더를 **현재 DSH 대화 세션에 알림으로 전달**할 수 있습니다. 이 알림을 처리할 때의 모델 호출은 사용자의 DSH 설정과 제공자 정책을 따릅니다.
- 불필요한 실행 기록은 **결과정보 → 전체 삭제**로 지울 수 있습니다. 백업이나 공유 전에는 데이터 폴더 전체를 개인정보로 취급하세요.
- 이 저장소의 `data/stores.example.csv`에는 가상의 점포만 들어 있습니다. 실제 개인 점포 목록, 주문 기록, 자격 증명은 저장소에 커밋하지 마세요.

## 문제 해결

- **站斧 연결 안 됨 / `ECONNREFUSED`:** 站斧가 WebDriver HTTP 모드인지 확인하세요. **站斧 다시 켜기**는 모든 점포 브라우저를 닫으므로 먼저 저장 작업을 마치세요.
- **점포를 찾지 못함:** CSV의 `mall_id`·`mall_name`을 확인하거나 점포 ID를 직접 입력하세요. CSV가 없으면 점포명 검색은 비어 있습니다.
- **점포 ID가 숫자 이름과 같은 경우:** 플러그인은 이름 일치를 먼저 확인합니다. 혼동을 막기 위해 점포 이름은 고유하게 정하세요.
- **로그인·본인인증 화면:** 점포 브라우저에서 직접 완료한 뒤 다시 실행하세요.
- **품목을 찾지 못함:** 해당 점포가 그 상품·품목을 판매하는지, 상품번호·품목번호가 맞는지 확인하세요.
- **결제 직후 점검 화면 또는 `ORDER_NOT_CONFIRMED`:** 주문이 이미 생성되었을 수 있습니다. 결과정보에서 주문·입금 정보를 확인하고, 중복 결제를 위해 다시 실행하지 마세요.
- **결과 폴더를 열 수 없음:** 표시된 실행 기록 경로와 파일 권한을 확인하세요.

## 개발과 검증

```powershell
# 저장소 루트에서
npm test
```

오프라인 테스트는 실제 쿠팡이나 站斧를 호출하지 않고 다음을 확인합니다.

- 점포 CSV 없이 플러그인이 부팅되는지
- CSV의 필수 열을 읽고 점포를 검색하는지
- 새 설치에서 `go_order`가 꺼져 있고, 명시적으로 켰을 때만 활성화되는지
- 필수 패키지 파일과 구문이 유효한지

**실제 주문·결제·입금은 자동 테스트에 포함하지 않습니다.** 실제 실행 전에는 주문하지 않을 조건(또는 테스트 주문을 명시적으로 승인한 경우)으로 먼저 확인하세요. 테스트는 임시 폴더만 사용하며 저장소의 실제 데이터 폴더는 건드리지 않습니다.

### 구성

| 경로 | 설명 |
| --- | --- |
| `index.js` | DSH 호스트 절반: API 라우트, 실행 관리, 배치·예약, SSE 로그 |
| `client.js` | DSH 웹 클라이언트 절반: 사이드바 패널과 UI |
| `db.js` | 요청·결과 SQLite 저장소 |
| `engine/flow.js` | 검색·장바구니·주문서·주문 자동화 엔진 |
| `engine/zhanfu.js` | 站斧 상태 확인과 WebDriver 모드 재시작 |
| `engine/localize.js` | 한국어·영어·중국어 로그·오류 번역 |
| `vendor/playwright-core/` | 내장 Playwright 라이브러리(Apache-2.0, 라이선스 포함) |
| `data/stores.example.csv` | 가상 점포만 담은 카탈로그 형식 예시 |
| `test/` | 오프라인 회귀 테스트 |
| `testing/` | 테스트용 임시 데이터 폴더·로컬 HTTP 하네스 |
| `docs/` | 플러그인 상세 안내(한국어·영어·중국어) |

## 라이선스

이 프로젝트의 자체 코드는 [MIT 라이선스](LICENSE)로 배포합니다. `vendor/playwright-core/`는 Apache License 2.0이며 원 라이선스와 고지는 해당 폴더에 유지했습니다. 자세한 내용은 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)를 참고하세요.

## English quick start

This is a Windows-only DeepSeek Harness plugin for Coupang automation through 站斧 (ZhanFu) store browsers. **Fresh installs stop at checkout and never submit payment.** Real bank-transfer ordering is available only after you explicitly enable **Continue to order (bank transfer)** in settings.

1. Open DSH's **Plugins → Add plugin** and enter `github:ydj317/coupang-automation#v1.9.0` (or `github:ydj317/coupang-automation` to follow `main`). Alternatively, clone this repository and choose its folder.
2. Run 站斧 in WebDriver HTTP mode and ensure the store browser is logged in to Coupang.
3. Optionally place your own `mall_id,mall_name,...` CSV at `%USERPROFILE%\.dsh\coupang-automation\stores.csv` or point `COUPANG_STORES_CSV` to it. No private store catalog is shipped; you can also enter a numeric store ID directly.
4. Open **Coupang automation** in the sidebar. Read [README.en.md](README.en.md) for the full English guide.

**Never commit** your store catalog, run logs, screenshots, database or `.env` files. They can contain account, order, address and payment details.
