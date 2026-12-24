/**
 * Client half of the Coupang automation bundle.
 *
 * Adds a "쿠팡 자동화" entry to the left sidebar and a full panel page with four
 * tabs (single test / requests / results / settings). The page talks to the Host
 * half over same-origin `/coupang-automation/api/*`; this file only renders UI and
 * never changes the request or response formats.
 *
 * DSH loads `./client` as a single script through `window.__ModuleLoader__`, so the
 * file stays in one piece and is organised in sections:
 *   1. constants        4. icons and small presentational components
 *   2. dictionaries     5. CoupangPanel (state, effects, actions, screens)
 *   3. styles           6. registration
 *
 * Styling follows the DSH web-styling / ui-radius standards: semantic
 * `--dsw-alias-*` tokens only, `--dsw-radius-*` by component role, 0.5px hairline
 * borders, elevation shadows (no border) on dialogs, hover under `(hover: hover)`.
 */
window.__ModuleLoader__.load({
  id: '@local/coupang-automation',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useCallback } = React

    // ─── 1. constants ──────────────────────────────────────────────────────

    const BASE = '/coupang-automation'
    const NS = 'coupangAutomation'
    const STORE_DEFAULT = ''
    const PANEL_ID = 'coupang-automation'
    const RELOAD_RESUME_KEY = 'coupang-automation.reload-resume'
    const RELOAD_TAB_KEY = 'coupang-automation.reload-tab'
    const TAB_IDS = ['single', 'requests', 'results', 'settings']

    const STEP_KEYS = ['step.0', 'step.1', 'step.2', 'step.3', 'step.4', 'step.5', 'step.6', 'step.7', 'step.8']
    const SHOT_LABELS = {
      '01_search.png': 'shot.search',
      '02_product.png': 'shot.product',
      '03_item.png': 'shot.item',
      '04_cart.png': 'shot.cart',
      '05_checkout.png': 'shot.checkout',
      '06_order.png': 'shot.order',
      '99_error.png': 'shot.error',
    }
    const ZF_PHASES = ['starting', 'closing', 'killing', 'waiting']
    const ZF_ERROR_CODES = ['ZHANFU_PORT_TIMEOUT', 'ZHANFU_EXE_MISSING', 'ZHANFU_KILL_FAILED', 'ZHANFU_SPAWN_FAILED', 'ZHANFU_EXITED', 'ZHANFU_RESTART_TIMEOUT']

    // ─── 2. dictionaries (ko / en / zh share exactly the same keys) ───────

    const ko = {
      panel: '쿠팡 자동화',
      title: '쿠팡 자동 구매',
      subtitle: '점포 브라우저로 상품을 찾아 주문서까지 이동하고, 설정 시 무통장입금 주문까지 진행합니다.',
      'tab.single': '단건 테스트',
      'tab.requests': '요청정보',
      'tab.results': '결과정보',
      'tab.settings': '공통설정',

      connChecking: '站斧 확인 중',
      connConnected: '站斧 연결됨',
      connDown: '站斧 연결 안 됨',
      connRestarting: '站斧 다시 켜는 중',
      connDownTitle: '站斧가 WebDriver 모드가 아닙니다',
      connDownRunning: '站斧가 일반 모드로 실행 중이라 포트 {port}가 닫혀 있습니다. 지금 실행하면 연결 단계에서 실패합니다.',
      connDownStopped: '站斧가 꺼져 있습니다. 지금 실행하면 연결 단계에서 실패합니다.',
      connDownAction: '站斧 다시 켜기를 누르면 WebDriver 모드로 다시 켭니다.',
      hostDown: '플러그인 서버에 연결할 수 없습니다: {reason}',
      engineDown: '자동화 엔진을 불러오지 못했습니다. {hint}',
      dismiss: '닫기',

      zhanfuRestart: '站斧 다시 켜기',
      zhanfuRestarting: '다시 켜는 중…',
      zhanfuConfirm: '열려 있는 매장 브라우저가 모두 닫힙니다. 계속할까요?',
      zhanfuConfirmDesc: '站斧를 모두 닫은 뒤 WebDriver 모드(포트 {port})로 다시 켭니다. 최대 1분 정도 걸립니다.',
      zhanfuConfirmAction: '다시 켜기',
      zhanfuConnected: 'WebDriver 연결됨',
      zhanfuNormal: '일반 모드 또는 꺼짐',
      zhanfuRunningNormal: '站斧 실행 중 (일반 모드)',
      zhanfuStopped: '站斧 꺼짐',
      zhanfuStatusChecking: '站斧 상태 확인 중…',
      zhanfuBusy: '자동화가 실행 중이라 站斧를 다시 켤 수 없습니다. 실행이 끝난 뒤 다시 시도하세요.',
      zhanfuHint: '站斧가 자동 업데이트 후 일반 모드로 다시 켜지면 포트가 닫혀 실행이 실패합니다. 이때 다시 켜기를 누르세요.',
      zhanfuExe: '站斧 실행 파일',
      zhanfuExeHint: '파일 이름은 站斧.exe 여야 합니다.',
      'zf.phase.starting': '站斧를 WebDriver 모드로 실행하는 중…',
      'zf.phase.closing': '站斧 종료 중…',
      'zf.phase.killing': '站斧가 응답하지 않아 강제 종료하는 중…',
      'zf.phase.waiting': '포트 {port} 가 열리기를 기다리는 중… (최대 60초)',
      'zf.done': '站斧가 WebDriver 모드로 켜졌습니다 (127.0.0.1:{port}). 다시 실행하면 됩니다.',
      'zf.err.ZHANFU_PORT_TIMEOUT': '站斧는 켰지만 60초 안에 포트 {port} 가 열리지 않았습니다. 站斧 로그인 화면이 떠 있으면 로그인한 뒤 상태를 다시 확인하세요.',
      'zf.err.ZHANFU_EXE_MISSING': '站斧 실행 파일을 찾지 못했습니다. 공통설정의 站斧 실행 파일 경로를 확인하세요.',
      'zf.err.ZHANFU_KILL_FAILED': '站斧 프로세스를 종료하지 못했습니다. 작업 관리자에서 站斧를 직접 종료한 뒤 다시 시도하세요.',
      'zf.err.ZHANFU_SPAWN_FAILED': '站斧를 실행하지 못했습니다.',
      'zf.err.ZHANFU_EXITED': '站斧가 실행 직후 바로 종료되었습니다 (code {code}). 站斧를 직접 한 번 실행해 보고 업데이트 창이나 오류 창이 뜨는지 확인하세요.',
      'zf.err.ZHANFU_RESTART_TIMEOUT': '站斧 다시 켜기가 90초 안에 끝나지 않았고 포트 {port} 도 닫혀 있습니다. 站斧 로그인 화면을 확인하세요.',
      'zf.err.default': '站斧 다시 켜기에 실패했습니다.',
      zhanfuFetchError: '站斧 상태를 가져오지 못했습니다: {reason}',
      zhanfuStatusFailed: '상태 확인 실패',

      formTitle: '새 실행',
      store: '점포',
      storePlaceholder: '점포명 또는 ID 검색 (예: demo-store-1)',
      storeSearching: '검색 중…',
      storeEmpty: '일치하는 점포가 없습니다. 점포 ID를 직접 입력할 수 있습니다.',
      storeUseId: 'ID {id} 그대로 사용',
      storeChange: '점포 변경',
      keyword: '키워드',
      keywordPlaceholder: '예: 논슬립 어깨뿔방지 옷걸이',
      product: '상품번호',
      productPlaceholder: '예: 1000000001',
      item: '품목번호',
      itemPlaceholder: '예: 2000000001',
      quantity: '구매 수량',
      quantityDec: '수량 줄이기',
      quantityInc: '수량 늘리기',
      requiredStore: '점포를 선택하세요.',
      requiredKeyword: '키워드를 입력하세요.',
      requiredProduct: '상품번호는 숫자만 입력하세요.',
      requiredItem: '품목번호는 숫자만 입력하세요.',
      requiredQuantity: '구매 수량은 1~99 사이여야 합니다.',
      checkoutRequired: '구매 화면까지 진행하려면 장바구니 담기를 켜세요.',
      optionsSummary: '실행 옵션',
      editOptions: '변경',
      pagesCount: '{count}페이지',
      browse: '인간형 둘러보기',
      browseHint: '메인·검색 결과 페이지를 천천히 둘러봅니다.',
      pages: '검색 결과 페이지 수',
      addToCart: '장바구니 담기',
      goCheckout: '구매 화면(주문서)까지 진행',
      goOrder: '주문까지 진행 (무통장입금)',
      goOrderHint: '기본값은 꺼짐입니다. 켜면 주문서에서 결제하기를 눌러 실제 무통장입금 주문을 생성하고 입금 계좌를 기록합니다. 입금은 직접 해야 합니다.',
      goOrderRequired: '주문까지 진행하려면 장바구니 담기와 구매 화면 진행을 모두 켜세요.',
      fastOrder: '빠른 주문 (둘러보기·상세 연출 생략)',
      fastOrderHint: '주문까지 진행할 때 검색 결과 둘러보기와 상품 상세 연출을 생략하고 중간 캡처를 줄여 약 3분 안에 끝내도록 합니다.',
      fastOrderTag: '빠른 주문',
      blockImages: '상품 이미지 로드 차단 (실험적)',
      blockImagesHint: '상품 상세 페이지에서 모든 이미지 요청을 차단합니다. 측정상 전체 속도는 오히려 느려질 수 있습니다.',
      concurrency: '동시 실행 수',
      concurrencyHint: '요청정보를 실행할 때 동시에 돌릴 점포 수 (1~4)',
      note: '결제는 하지 않습니다. 주문서 화면에서 멈춥니다.',
      noteOrder: '주문 완료까지 진행합니다. 실제 주문이 생성되며 입금은 직접 해야 합니다.',
      start: '자동 진행 시작',
      starting: '시작 중…',
      cancel: '중지',
      cancelling: '중지 중…',
      runAgain: '같은 값으로 다시 실행',

      progress: '진행 상황',
      idle: '대기 중',
      queued: '대기',
      running: '진행 중',
      succeeded: '완료',
      failed: '실패',
      cancelled: '중지됨',
      runEmptyTitle: '아직 실행한 테스트가 없습니다',
      runEmptyDesc: '왼쪽에 값을 넣고 자동 진행 시작을 누르세요. 진행 단계·실시간 로그·화면 캡처가 여기에 표시됩니다.',
      log: '실시간 로그',
      logEmpty: '아직 로그가 없습니다.',
      downloadLog: '로그 내려받기',
      checkoutReached: '구매 화면(주문서)에 도착했습니다',
      paymentNote: '결제 버튼은 누르지 않았습니다.',
      finalUrl: '최종 페이지',
      elapsed: '소요 시간',
      orderSummary: '주문서 요약',
      screenshots: '화면 캡처',
      openImage: '크게 보기',
      failTitle: '실행 실패',
      failedAtStep: '{step} 단계에서 실패',
      nextStep: '다음 할 일',
      showFailureShot: '실패 화면 보기',
      history: '최근 실행',
      historyEmpty: '실행 기록이 없습니다.',

      'step.0': '연결',
      'step.1': '로그인',
      'step.2': '검색',
      'step.3': '둘러보기',
      'step.4': '상품',
      'step.5': '품목',
      'step.6': '담기',
      'step.7': '구매 화면',
      'step.8': '주문 완료',
      'shot.search': '검색 결과',
      'shot.product': '상품 상세',
      'shot.item': '품목 선택',
      'shot.cart': '장바구니',
      'shot.checkout': '주문서(구매 화면)',
      'shot.order': '주문 완료',
      'shot.error': '실패 화면',

      requestsSummary: '요청 {total}건 · 실행 대상 {runnable}건',
      requestsRule: '완료된 행은 다시 실행하지 않습니다. 같은 요청을 다시 돌리려면 행을 복사하세요.',
      addRow: '행 추가',
      copyRow: '행 복사',
      deleteRow: '행 삭제',
      excelUpload: '엑셀 업로드',
      templateDownload: '템플릿 다운로드',
      uploadDesc: '템플릿을 내려받아 입력한 뒤 업로드하면 요청정보 아래에 행이 추가됩니다.',
      uploadColumns: '파일 열 이름: 购买店铺 · 关键词 · 商品编号 · 选项编号 · 数量',
      uploadStep1: '1. 템플릿 받기',
      uploadStep2: '2. 파일 선택',
      dropHint: '파일을 여기로 끌어다 놓거나 눌러서 선택하세요 (xlsx · xlsm · csv)',
      uploadAction: '업로드',
      uploading: '업로드 중…',
      rowsImported: '{count}행을 가져왔습니다.',
      save: '저장',
      saving: '저장 중…',
      saved: '저장되었습니다.',
      unsaved: '저장하지 않은 변경 사항이 있습니다',
      runNowCount: '{count}건 바로 돌리기',
      noRunnable: '다시 실행할 요청이 없습니다. (완료 건 제외)',
      runBatchStarted: '배치를 시작했습니다.',
      noRequests: '요청이 없습니다',
      noRequestsDesc: '행을 추가하거나 엑셀 파일을 업로드해 여러 건을 한 번에 실행하세요.',
      plan: '매일 자동 실행',
      planTime: '실행 시각',
      nextRun: '다음 실행 {time}',
      planOffHint: '켜면 매일 이 시각에 실행 대상 행을 모두 실행합니다.',
      deleteAll: '전체 삭제',
      deleteRequestsConfirm: '요청정보 {count}건을 모두 삭제할까요? 되돌릴 수 없습니다.',
      deleteResultsConfirm: '결과 {count}건을 모두 삭제할까요? 캡처와 로그도 함께 지워지며 되돌릴 수 없습니다.',
      confirmDelete: '삭제',
      cancelAction: '취소',
      deleted: '삭제되었습니다.',
      batchRunning: '배치 실행 중',
      batchFinished: '배치 완료',
      batchProgress: '{done}/{total}건 처리',
      batchFailed: '실패 {count}건',
      viewResults: '결과 보기',

      resultsDownload: 'CSV 다운로드',
      refresh: '새로고침',
      refreshing: '새로고침 중…',
      refreshed: '새로고침했습니다.',
      refreshFailed: '일부 정보를 불러오지 못했습니다. 잠시 후 다시 시도하세요.',
      refreshHint: '결과·요청·연결 상태를 다시 불러옵니다. 입력 중인 내용과 저장하지 않은 변경 사항은 유지됩니다.',
      reloadPage: '전체 화면 새로고침',
      reloadHint: 'DSH 화면 전체를 다시 불러옵니다. 입력 중인 내용과 저장하지 않은 변경 사항은 사라지니 먼저 저장하세요.',
      reloadUnsaved: '저장하지 않은 요청·설정 변경 사항이 있습니다. 전체 화면을 새로고침하면 이 변경 사항이 사라집니다. 계속할까요?',
      reloadConfirmAction: '새로고침',
      noResults: '결과가 없습니다',
      noResultsDesc: '단건 테스트나 요청정보를 실행하면 결과가 여기에 쌓입니다.',
      noFiltered: '이 조건에 맞는 결과가 없습니다.',
      filterAll: '전체',
      filterSucceeded: '완료',
      filterFailed: '실패',
      openDetail: '로그·상세 보기',
      agentNotified: '대화 AI에 알림 전송됨',
      agentSkipped: '알림 생략',
      close: '닫기',
      prev: '이전',
      next: '다음',
      openOriginal: '원본 열기',

      settingsRun: '실행 옵션',
      settingsRunDesc: '단건 테스트·요청정보·플랜 실행에 모두 적용됩니다. 구매 수량은 요청마다 지정합니다.',
      settingsZhanfu: '站斧 연결',
      settingsZhanfuDesc: '자동화는 WebDriver 모드로 켜진 站斧 점포 브라우저에 연결해 동작합니다.',
      settingsEnv: '환경 정보',
      apiPort: '站斧 API 포트',
      healthEngine: '자동화 엔진',
      healthStores: '점포 목록',
      storesCount: '{count}개',
      runsFolder: '실행 기록 폴더',
      checking: '확인 중',
      down: '사용 불가',
      storeSyncTitle: '站斧 점포 목록',
      storeSyncButton: '점포 목록 새로고침',
      storeSyncing: '점포 목록 불러오는 중…',
      storeSyncOk: '站斧에서 점포 {count}개를 불러왔습니다.',
      storeSyncPending: '站斧 점포 목록을 아직 불러오지 못했습니다. 站斧 로그인 후 다시 시도하세요.',
      storeSyncError: '점포 목록 동기화 실패: {reason}',
      updateTitle: '플러그인 업데이트',
      updateInstalled: '설치 버전',
      updateLatest: '최신 버전',
      updateAuto: '자동 업데이트',
      updateAutoHint: '새 버전이 공개되면 실행 중이 아닐 때 공식 GitHub 릴리스로 자동 업데이트합니다.',
      updateCheck: '업데이트 확인',
      updateChecking: '확인 중…',
      updateApply: '지금 업데이트',
      updateApplying: '업데이트 설치 중…',
      updateUpToDate: '최신 버전입니다.',
      updateAvailable: '새 버전 {version} 사용 가능',
      updateIdle: '업데이트를 확인하지 않았습니다.',
      updateError: '업데이트 오류: {reason}',
      updateApplied: 'v{version} 설치를 완료했습니다. 플러그인이 다시 로드됩니다.',
      updateReloading: '업데이트 설치를 요청했습니다. 화면이 다시 로드되면 버전을 확인하세요.',

      'col.store': '점포',
      'col.keyword': '키워드',
      'col.product': '상품번호',
      'col.item': '품목번호',
      'col.quantity': '수량',
      'col.status': '상태',
      'col.time': '시간',
      'col.elapsed': '소요',
      'col.reason': '실패 원인',
      'col.order': '주문·입금',
      'col.agent': 'AI 호출',
      'col.screens': '캡처',
      orderPlaced: '주문이 생성되었습니다',
      orderWaiting: '입금대기중',
      orderPaid: '결제완료',
      orderUnknown: '확인 필요',
      orderUnknownHint: '주문은 생성됐지만 입금 계좌를 확인하지 못했습니다. 주문 상세를 확인하세요.',
      orderId: '주문번호',
      depositBank: '입금 은행',
      depositAccount: '입금 계좌',
      depositor: '예금주',
      depositAmount: '입금 금액',
      depositDeadline: '입금기한',
      orderDetailLink: '주문 상세',
      orderResult: '주문결과',
      orderResultTitle: '주문결과 상세',
      orderInfoSection: '주문 정보',
      paymentInfoSection: '결제 정보',
      orderStatusLabel: '주문 상태',
      orderOrderedAt: '주문 일시',
      orderResultRunId: '실행 ID',
      orderResultExecutedAt: '실행 일시',
      paymentMethod: '결제 수단',
      paymentBankTransfer: '무통장입금 (가상계좌)',
      orderTotalAmount: '총 주문 금액',
      orderProductName: '상품명',
      orderDepositNotice: '아직 입금 전입니다. {deadline}까지 아래 계좌로 {amount}원을 입금해야 주문이 확정됩니다.',
    }

    const en = {
      panel: 'Coupang automation',
      title: 'Coupang auto purchase',
      subtitle: 'Finds the product in a store browser, goes to checkout, and can continue to a bank-transfer order depending on the settings.',
      'tab.single': 'Single test',
      'tab.requests': 'Requests',
      'tab.results': 'Results',
      'tab.settings': 'Settings',

      connChecking: 'Checking ZhanFu',
      connConnected: 'ZhanFu connected',
      connDown: 'ZhanFu not connected',
      connRestarting: 'Restarting ZhanFu',
      connDownTitle: 'ZhanFu is not in WebDriver mode',
      connDownRunning: 'ZhanFu is running in normal mode, so port {port} is closed. A run started now fails at the Connect step.',
      connDownStopped: 'ZhanFu is not running. A run started now fails at the Connect step.',
      connDownAction: 'Restart ZhanFu to bring it back in WebDriver mode.',
      hostDown: 'Cannot reach the plugin server: {reason}',
      engineDown: 'The automation engine could not be loaded. {hint}',
      dismiss: 'Dismiss',

      zhanfuRestart: 'Restart ZhanFu',
      zhanfuRestarting: 'Restarting…',
      zhanfuConfirm: 'All open store browsers will be closed. Continue?',
      zhanfuConfirmDesc: 'ZhanFu will be closed and started again in WebDriver mode (port {port}). This can take up to a minute.',
      zhanfuConfirmAction: 'Restart',
      zhanfuConnected: 'WebDriver connected',
      zhanfuNormal: 'Normal mode or not running',
      zhanfuRunningNormal: 'ZhanFu running (normal mode)',
      zhanfuStopped: 'ZhanFu not running',
      zhanfuStatusChecking: 'Checking ZhanFu…',
      zhanfuBusy: 'An automation run is in progress, so ZhanFu cannot be restarted. Try again after it finishes.',
      zhanfuHint: 'After an auto-update ZhanFu comes back in normal mode with its WebDriver port closed, so runs fail. Restart it when that happens.',
      zhanfuExe: 'ZhanFu executable',
      zhanfuExeHint: 'The file name must be 站斧.exe.',
      'zf.phase.starting': 'Starting ZhanFu in WebDriver mode…',
      'zf.phase.closing': 'Closing ZhanFu…',
      'zf.phase.killing': 'ZhanFu did not respond; force-closing…',
      'zf.phase.waiting': 'Waiting for port {port} to open… (up to 60 s)',
      'zf.done': 'ZhanFu is running in WebDriver mode (127.0.0.1:{port}). You can run again.',
      'zf.err.ZHANFU_PORT_TIMEOUT': 'ZhanFu started, but port {port} did not open within 60 s. If the ZhanFu sign-in screen is showing, sign in and check the status again.',
      'zf.err.ZHANFU_EXE_MISSING': 'ZhanFu executable not found. Check the executable path in Settings.',
      'zf.err.ZHANFU_KILL_FAILED': 'Could not close ZhanFu. Close it in Task Manager and try again.',
      'zf.err.ZHANFU_SPAWN_FAILED': 'Could not start ZhanFu.',
      'zf.err.ZHANFU_EXITED': 'ZhanFu exited right after starting (code {code}). Start ZhanFu once by hand and check for an update or error window.',
      'zf.err.ZHANFU_RESTART_TIMEOUT': 'Restarting ZhanFu did not finish within 90 s and port {port} is still closed. Check the ZhanFu sign-in screen.',
      'zf.err.default': 'Failed to restart ZhanFu.',
      zhanfuFetchError: 'Could not get the ZhanFu status: {reason}',
      zhanfuStatusFailed: 'Status check failed',

      formTitle: 'New run',
      store: 'Store',
      storePlaceholder: 'Search by store name or ID (e.g. demo-store-1)',
      storeSearching: 'Searching…',
      storeEmpty: 'No matching store. You can enter a store ID directly.',
      storeUseId: 'Use ID {id} as-is',
      storeChange: 'Change store',
      keyword: 'Keyword',
      keywordPlaceholder: 'e.g. non-slip shoulder hanger',
      product: 'Product number',
      productPlaceholder: 'e.g. 1000000001',
      item: 'Item number',
      itemPlaceholder: 'e.g. 2000000001',
      quantity: 'Quantity',
      quantityDec: 'Decrease quantity',
      quantityInc: 'Increase quantity',
      requiredStore: 'Choose a store.',
      requiredKeyword: 'Enter a keyword.',
      requiredProduct: 'Product number must be digits.',
      requiredItem: 'Item number must be digits.',
      requiredQuantity: 'Quantity must be between 1 and 99.',
      checkoutRequired: 'Turn on "Add to cart" to continue to the checkout page.',
      optionsSummary: 'Run options',
      editOptions: 'Change',
      pagesCount: '{count} pages',
      browse: 'Human-like browsing',
      browseHint: 'Scrolls the home and search result pages slowly.',
      pages: 'Search result pages',
      addToCart: 'Add to cart',
      goCheckout: 'Continue to the checkout page',
      goOrder: 'Continue to order (bank transfer)',
      goOrderHint: 'Off by default. When enabled, clicks Pay on the checkout page to create a real bank-transfer order and save the deposit account. You must transfer the money yourself.',
      goOrderRequired: 'Turn on both "Add to cart" and "Continue to the checkout page" to continue to order.',
      fastOrder: 'Fast order (skip browsing and detail effects)',
      fastOrderHint: 'Skips search browsing and product-detail effects and reduces intermediate screenshots for ordering, targeting about three minutes.',
      fastOrderTag: 'Fast order',
      blockImages: 'Block product images (experimental)',
      blockImagesHint: 'Blocks all image requests on the product page. Measurements showed this can actually make the full run slower.',
      concurrency: 'Concurrency',
      concurrencyHint: 'Stores run at once when running requests (1–4)',
      note: 'Payment is never submitted. The run stops at the checkout page.',
      noteOrder: 'Continues through order completion. A real order is created; you must transfer the payment yourself.',
      start: 'Start run',
      starting: 'Starting…',
      cancel: 'Stop',
      cancelling: 'Stopping…',
      runAgain: 'Run again with these values',

      progress: 'Progress',
      idle: 'Idle',
      queued: 'Queued',
      running: 'Running',
      succeeded: 'Completed',
      failed: 'Failed',
      cancelled: 'Stopped',
      runEmptyTitle: 'No test run yet',
      runEmptyDesc: 'Fill in the form and press Start run. Steps, the live log and screenshots appear here.',
      log: 'Live log',
      logEmpty: 'No log entries yet.',
      downloadLog: 'Download log',
      checkoutReached: 'Reached the checkout page',
      paymentNote: 'The payment button was not pressed.',
      finalUrl: 'Final page',
      elapsed: 'Elapsed',
      orderSummary: 'Checkout summary',
      screenshots: 'Screenshots',
      openImage: 'Open full size',
      failTitle: 'Run failed',
      failedAtStep: 'Failed at {step}',
      nextStep: 'What to do next',
      showFailureShot: 'Show failure screen',
      history: 'Recent runs',
      historyEmpty: 'No runs yet.',

      'step.0': 'Connect',
      'step.1': 'Sign-in',
      'step.2': 'Search',
      'step.3': 'Browse',
      'step.4': 'Product',
      'step.5': 'Item',
      'step.6': 'Cart',
      'step.7': 'Checkout',
      'step.8': 'Place order',
      'shot.search': 'Search results',
      'shot.product': 'Product page',
      'shot.item': 'Item selection',
      'shot.cart': 'Cart',
      'shot.checkout': 'Checkout page',
      'shot.order': 'Order complete',
      'shot.error': 'Failure screen',

      requestsSummary: '{total} requests · {runnable} to run',
      requestsRule: 'Completed rows are not run again. Copy a row to run the same request again.',
      addRow: 'Add row',
      copyRow: 'Copy row',
      deleteRow: 'Delete row',
      excelUpload: 'Upload Excel',
      templateDownload: 'Download template',
      uploadDesc: 'Download the template, fill it in and upload it. The rows are added below your requests.',
      uploadColumns: 'File columns: 购买店铺 · 关键词 · 商品编号 · 选项编号 · 数量',
      uploadStep1: '1. Get the template',
      uploadStep2: '2. Choose the file',
      dropHint: 'Drop a file here or click to choose (xlsx · xlsm · csv)',
      uploadAction: 'Upload',
      uploading: 'Uploading…',
      rowsImported: '{count} rows imported.',
      save: 'Save',
      saving: 'Saving…',
      saved: 'Saved.',
      unsaved: 'You have unsaved changes',
      runNowCount: 'Run {count} now',
      noRunnable: 'No requests to run (completed rows are skipped).',
      runBatchStarted: 'Batch started.',
      noRequests: 'No requests',
      noRequestsDesc: 'Add rows or upload an Excel file to run many requests at once.',
      plan: 'Daily auto-run',
      planTime: 'Run time',
      nextRun: 'Next run {time}',
      planOffHint: 'When on, every runnable row runs at this time each day.',
      deleteAll: 'Delete all',
      deleteRequestsConfirm: 'Delete all {count} request rows? This cannot be undone.',
      deleteResultsConfirm: 'Delete all {count} results? Screenshots and logs are removed too. This cannot be undone.',
      confirmDelete: 'Delete',
      cancelAction: 'Cancel',
      deleted: 'Deleted.',
      batchRunning: 'Batch running',
      batchFinished: 'Batch finished',
      batchProgress: '{done}/{total} processed',
      batchFailed: '{count} failed',
      viewResults: 'View results',

      resultsDownload: 'Download CSV',
      refresh: 'Refresh',
      refreshing: 'Refreshing…',
      refreshed: 'Refreshed.',
      refreshFailed: 'Some data could not be loaded. Try again shortly.',
      refreshHint: 'Reloads results, requests and connection status. What you are typing and unsaved changes are kept.',
      reloadPage: 'Reload whole page',
      reloadHint: 'Reloads the entire DSH screen. What you are typing and unsaved changes will be lost, so save first.',
      reloadUnsaved: 'You have unsaved request or settings changes. Reloading the whole page will discard them. Continue?',
      reloadConfirmAction: 'Reload',
      noResults: 'No results',
      noResultsDesc: 'Results from single tests and requests collect here.',
      noFiltered: 'No results match this filter.',
      filterAll: 'All',
      filterSucceeded: 'Completed',
      filterFailed: 'Failed',
      openDetail: 'Log and details',
      agentNotified: 'Notified the chat agent',
      agentSkipped: 'Notification skipped',
      close: 'Close',
      prev: 'Previous',
      next: 'Next',
      openOriginal: 'Open original',

      settingsRun: 'Run options',
      settingsRunDesc: 'Applies to single tests, requests and scheduled runs. Quantity is set per request.',
      settingsZhanfu: 'ZhanFu connection',
      settingsZhanfuDesc: 'Automation attaches to ZhanFu store browsers started in WebDriver mode.',
      settingsEnv: 'Environment',
      apiPort: 'ZhanFu API port',
      healthEngine: 'Automation engine',
      healthStores: 'Store catalog',
      storesCount: '{count} stores',
      runsFolder: 'Run records folder',
      checking: 'Checking',
      down: 'Unavailable',
      storeSyncTitle: 'ZhanFu store catalog',
      storeSyncButton: 'Refresh stores',
      storeSyncing: 'Loading stores…',
      storeSyncOk: 'Loaded {count} stores from ZhanFu.',
      storeSyncPending: 'The ZhanFu store list has not been loaded yet. Sign in to ZhanFu and try again.',
      storeSyncError: 'Store sync failed: {reason}',
      updateTitle: 'Plugin updates',
      updateInstalled: 'Installed version',
      updateLatest: 'Latest version',
      updateAuto: 'Automatic updates',
      updateAutoHint: 'When a new release is published, updates automatically from the official GitHub release while no automation is running.',
      updateCheck: 'Check for updates',
      updateChecking: 'Checking…',
      updateApply: 'Update now',
      updateApplying: 'Installing update…',
      updateUpToDate: 'You are on the latest version.',
      updateAvailable: 'Version {version} is available',
      updateIdle: 'Updates have not been checked yet.',
      updateError: 'Update error: {reason}',
      updateApplied: 'Version {version} was installed. The plugin will reload.',
      updateReloading: 'The update was requested. Check the version after the page reloads.',

      'col.store': 'Store',
      'col.keyword': 'Keyword',
      'col.product': 'Product',
      'col.item': 'Item',
      'col.quantity': 'Qty',
      'col.status': 'Status',
      'col.time': 'Time',
      'col.elapsed': 'Elapsed',
      'col.reason': 'Failure reason',
      'col.order': 'Order / deposit',
      'col.agent': 'AI call',
      'col.screens': 'Shots',
      orderPlaced: 'Order created',
      orderWaiting: 'Awaiting deposit',
      orderPaid: 'Paid',
      orderUnknown: 'Review needed',
      orderUnknownHint: 'The order was created, but the deposit account could not be read. Check the order detail.',
      orderId: 'Order number',
      depositBank: 'Deposit bank',
      depositAccount: 'Deposit account',
      depositor: 'Depositor',
      depositAmount: 'Deposit amount',
      depositDeadline: 'Deposit deadline',
      orderDetailLink: 'Order detail',
      orderResult: 'Order result',
      orderResultTitle: 'Order result details',
      orderInfoSection: 'Order information',
      paymentInfoSection: 'Payment information',
      orderStatusLabel: 'Order status',
      orderOrderedAt: 'Ordered at',
      orderResultRunId: 'Run ID',
      orderResultExecutedAt: 'Run time',
      paymentMethod: 'Payment method',
      paymentBankTransfer: 'Bank transfer (virtual account)',
      orderTotalAmount: 'Order total',
      orderProductName: 'Product name',
      orderDepositNotice: 'Not deposited yet. Deposit {amount} to the account below by {deadline} to confirm the order.',
    }

    const zh = {
      panel: '酷澎自动化',
      title: '酷澎自动购买',
      subtitle: '用店铺浏览器找到商品并进入结算页面，可按设置继续提交无存折转账订单。',
      'tab.single': '单件测试',
      'tab.requests': '请求信息',
      'tab.results': '结果信息',
      'tab.settings': '通用设置',

      connChecking: '正在检查站斧',
      connConnected: '站斧已连接',
      connDown: '站斧未连接',
      connRestarting: '正在重启站斧',
      connDownTitle: '站斧未处于 WebDriver 模式',
      connDownRunning: '站斧正以普通模式运行，端口 {port} 未打开。现在执行会在“连接”步骤失败。',
      connDownStopped: '站斧未运行。现在执行会在“连接”步骤失败。',
      connDownAction: '点击“重新启动站斧”即可以 WebDriver 模式重新启动。',
      hostDown: '无法连接插件服务：{reason}',
      engineDown: '无法加载自动化引擎。{hint}',
      dismiss: '关闭',

      zhanfuRestart: '重新启动站斧',
      zhanfuRestarting: '正在重启…',
      zhanfuConfirm: '所有已打开的店铺浏览器都会关闭。是否继续？',
      zhanfuConfirmDesc: '将关闭站斧并以 WebDriver 模式（端口 {port}）重新启动，最多约需 1 分钟。',
      zhanfuConfirmAction: '重新启动',
      zhanfuConnected: 'WebDriver 已连接',
      zhanfuNormal: '普通模式或未运行',
      zhanfuRunningNormal: '站斧运行中（普通模式）',
      zhanfuStopped: '站斧未运行',
      zhanfuStatusChecking: '正在检查站斧…',
      zhanfuBusy: '自动化正在执行，无法重新启动站斧。请在执行结束后重试。',
      zhanfuHint: '站斧自动更新后会以普通模式重新启动，WebDriver 端口关闭导致执行失败。出现这种情况时请重新启动站斧。',
      zhanfuExe: '站斧程序路径',
      zhanfuExeHint: '文件名必须是 站斧.exe。',
      'zf.phase.starting': '正在以 WebDriver 模式启动站斧…',
      'zf.phase.closing': '正在关闭站斧…',
      'zf.phase.killing': '站斧无响应，正在强制关闭…',
      'zf.phase.waiting': '正在等待端口 {port} 打开…（最长 60 秒）',
      'zf.done': '站斧已以 WebDriver 模式启动（127.0.0.1:{port}），可以重新执行。',
      'zf.err.ZHANFU_PORT_TIMEOUT': '站斧已启动，但端口 {port} 在 60 秒内未打开。如果出现站斧登录界面，请登录后重新检查状态。',
      'zf.err.ZHANFU_EXE_MISSING': '找不到站斧程序。请在通用设置中检查站斧程序路径。',
      'zf.err.ZHANFU_KILL_FAILED': '无法关闭站斧进程。请在任务管理器中手动结束后重试。',
      'zf.err.ZHANFU_SPAWN_FAILED': '无法启动站斧。',
      'zf.err.ZHANFU_EXITED': '站斧启动后立即退出（code {code}）。请手动启动一次站斧，检查是否出现更新或错误窗口。',
      'zf.err.ZHANFU_RESTART_TIMEOUT': '重新启动站斧未在 90 秒内完成，端口 {port} 仍未打开。请检查站斧登录界面。',
      'zf.err.default': '重新启动站斧失败。',
      zhanfuFetchError: '无法获取站斧状态：{reason}',
      zhanfuStatusFailed: '状态检查失败',

      formTitle: '新建执行',
      store: '购买店铺',
      storePlaceholder: '按店铺名或 ID 搜索（例如 demo-store-1）',
      storeSearching: '搜索中…',
      storeEmpty: '没有匹配的店铺，可以直接输入店铺 ID。',
      storeUseId: '直接使用 ID {id}',
      storeChange: '更换店铺',
      keyword: '关键词',
      keywordPlaceholder: '例如：防滑防肩角衣架',
      product: '商品编号',
      productPlaceholder: '例如：1000000001',
      item: '选项编号',
      itemPlaceholder: '例如：2000000001',
      quantity: '购买数量',
      quantityDec: '减少数量',
      quantityInc: '增加数量',
      requiredStore: '请选择购买店铺。',
      requiredKeyword: '请输入关键词。',
      requiredProduct: '商品编号必须是数字。',
      requiredItem: '选项编号必须是数字。',
      requiredQuantity: '购买数量必须在 1~99 之间。',
      checkoutRequired: '要进入结算页面，请开启“加入购物车”。',
      optionsSummary: '执行选项',
      editOptions: '修改',
      pagesCount: '{count} 页',
      browse: '拟人化浏览',
      browseHint: '在首页和搜索结果页缓慢滚动浏览。',
      pages: '搜索结果页数',
      addToCart: '加入购物车',
      goCheckout: '继续到结算页面',
      goOrder: '继续下单（无存折转账）',
      goOrderHint: '默认关闭。开启后会在结算页点击“支付”创建真实的无存折转账订单，并记录入账账号。汇款需要您自行完成。',
      goOrderRequired: '要继续下单，请同时开启“加入购物车”和“继续到结算页面”。',
      fastOrder: '快速下单（跳过浏览和详情演示）',
      fastOrderHint: '继续下单时跳过浏览搜索结果和商品详情演示，并减少中间截图，争取约 3 分钟内完成。',
      fastOrderTag: '快速下单',
      blockImages: '屏蔽商品图片加载（实验性）',
      blockImagesHint: '在商品详情页拦截所有图片请求。实测可能会让整体速度更慢。',
      concurrency: '并发执行数',
      concurrencyHint: '执行请求信息时同时运行的店铺数（1~4）',
      note: '不会提交支付，停在结算页面。',
      noteOrder: '将持续到下单完成。会创建真实订单，汇款需要您自行完成。',
      start: '开始自动执行',
      starting: '正在启动…',
      cancel: '停止',
      cancelling: '正在停止…',
      runAgain: '用相同的值再次执行',

      progress: '执行进度',
      idle: '等待中',
      queued: '排队中',
      running: '执行中',
      succeeded: '已完成',
      failed: '失败',
      cancelled: '已停止',
      runEmptyTitle: '还没有执行测试',
      runEmptyDesc: '在左侧填写信息并点击“开始自动执行”，执行步骤、实时日志和截图会显示在这里。',
      log: '实时日志',
      logEmpty: '暂无日志。',
      downloadLog: '下载日志',
      checkoutReached: '已进入结算页面',
      paymentNote: '未点击支付按钮。',
      finalUrl: '最终页面',
      elapsed: '耗时',
      orderSummary: '订单摘要',
      screenshots: '页面截图',
      openImage: '查看大图',
      failTitle: '执行失败',
      failedAtStep: '在“{step}”步骤失败',
      nextStep: '下一步',
      showFailureShot: '查看失败画面',
      history: '最近执行',
      historyEmpty: '暂无执行记录。',

      'step.0': '连接',
      'step.1': '登录',
      'step.2': '搜索',
      'step.3': '浏览',
      'step.4': '商品',
      'step.5': '选项',
      'step.6': '加购',
      'step.7': '结算',
      'step.8': '完成下单',
      'shot.search': '搜索结果',
      'shot.product': '商品详情',
      'shot.item': '选项选择',
      'shot.cart': '购物车',
      'shot.checkout': '结算页面',
      'shot.order': '下单完成',
      'shot.error': '失败画面',

      requestsSummary: '共 {total} 条请求 · 可执行 {runnable} 条',
      requestsRule: '已完成的行不会再次执行。要重复同一请求，请复制该行。',
      addRow: '添加行',
      copyRow: '复制行',
      deleteRow: '删除行',
      excelUpload: '上传 Excel',
      templateDownload: '下载模板',
      uploadDesc: '下载模板并填写后上传，行会追加到请求信息末尾。',
      uploadColumns: '文件列名：购买店铺 · 关键词 · 商品编号 · 选项编号 · 数量',
      uploadStep1: '1. 获取模板',
      uploadStep2: '2. 选择文件',
      dropHint: '将文件拖到此处或点击选择（xlsx · xlsm · csv）',
      uploadAction: '上传',
      uploading: '正在上传…',
      rowsImported: '已导入 {count} 行。',
      save: '保存',
      saving: '正在保存…',
      saved: '已保存。',
      unsaved: '有未保存的修改',
      runNowCount: '立即执行 {count} 条',
      noRunnable: '没有可执行的请求（已完成的跳过）。',
      runBatchStarted: '已开始批量执行。',
      noRequests: '暂无请求',
      noRequestsDesc: '添加行或上传 Excel 文件，一次执行多条请求。',
      plan: '每天自动执行',
      planTime: '执行时间',
      nextRun: '下次执行 {time}',
      planOffHint: '开启后，每天在此时间执行所有可执行的行。',
      deleteAll: '全部删除',
      deleteRequestsConfirm: '要删除全部 {count} 条请求吗？此操作无法撤销。',
      deleteResultsConfirm: '要删除全部 {count} 条结果吗？截图和日志也会一起删除，无法撤销。',
      confirmDelete: '删除',
      cancelAction: '取消',
      deleted: '已删除。',
      batchRunning: '批量执行中',
      batchFinished: '批量执行完成',
      batchProgress: '已处理 {done}/{total}',
      batchFailed: '失败 {count} 条',
      viewResults: '查看结果',

      resultsDownload: '下载 CSV',
      refresh: '刷新',
      refreshing: '正在刷新…',
      refreshed: '已刷新。',
      refreshFailed: '部分信息加载失败，请稍后重试。',
      refreshHint: '重新加载结果、请求和连接状态。正在输入的内容和未保存的修改会保留。',
      reloadPage: '刷新整个页面',
      reloadHint: '重新加载整个 DSH 页面。正在输入的内容和未保存的修改会丢失，请先保存。',
      reloadUnsaved: '有未保存的请求或设置修改。刷新整个页面会丢失这些修改，是否继续？',
      reloadConfirmAction: '刷新',
      noResults: '暂无结果',
      noResultsDesc: '单件测试和请求信息的执行结果会汇总在这里。',
      noFiltered: '没有符合条件的结果。',
      filterAll: '全部',
      filterSucceeded: '已完成',
      filterFailed: '失败',
      openDetail: '查看日志和详情',
      agentNotified: '已通知对话 AI',
      agentSkipped: '已跳过通知',
      close: '关闭',
      prev: '上一张',
      next: '下一张',
      openOriginal: '打开原图',

      settingsRun: '执行选项',
      settingsRunDesc: '适用于单件测试、请求信息和计划执行。购买数量在每条请求中单独指定。',
      settingsZhanfu: '站斧连接',
      settingsZhanfuDesc: '自动化会连接以 WebDriver 模式启动的站斧店铺浏览器。',
      settingsEnv: '环境信息',
      apiPort: '站斧 API 端口',
      healthEngine: '自动化引擎',
      healthStores: '店铺列表',
      storesCount: '{count} 个',
      runsFolder: '执行记录目录',
      checking: '检查中',
      down: '不可用',
      storeSyncTitle: '站斧店铺列表',
      storeSyncButton: '刷新店铺列表',
      storeSyncing: '正在加载店铺列表…',
      storeSyncOk: '已从站斧加载 {count} 个店铺。',
      storeSyncPending: '尚未读取到站斧店铺列表。请登录站斧后重试。',
      storeSyncError: '店铺列表同步失败：{reason}',
      updateTitle: '插件更新',
      updateInstalled: '已安装版本',
      updateLatest: '最新版本',
      updateAuto: '自动更新',
      updateAutoHint: '发布新版本后，在没有自动化任务运行时从官方 GitHub 发布页自动更新。',
      updateCheck: '检查更新',
      updateChecking: '检查中…',
      updateApply: '立即更新',
      updateApplying: '正在安装更新…',
      updateUpToDate: '已是最新版本。',
      updateAvailable: '有新版本 {version} 可用',
      updateIdle: '尚未检查更新。',
      updateError: '更新错误：{reason}',
      updateApplied: '版本 {version} 安装完成，插件将会重新加载。',
      updateReloading: '已请求安装更新。页面重新加载后请检查版本。',

      'col.store': '购买店铺',
      'col.keyword': '关键词',
      'col.product': '商品编号',
      'col.item': '选项编号',
      'col.quantity': '数量',
      'col.status': '状态',
      'col.time': '时间',
      'col.elapsed': '耗时',
      'col.reason': '失败原因',
      'col.order': '订单 / 入账',
      'col.agent': 'AI 调用',
      'col.screens': '截图',
      orderPlaced: '订单已创建',
      orderWaiting: '等待入账',
      orderPaid: '已付款',
      orderUnknown: '需要确认',
      orderUnknownHint: '订单已创建，但未能读取入账账号。请查看订单详情。',
      orderId: '订单编号',
      depositBank: '入账银行',
      depositAccount: '入账账号',
      depositor: '户名',
      depositAmount: '入账金额',
      depositDeadline: '入账截止时间',
      orderDetailLink: '订单详情',
      orderResult: '订单结果',
      orderResultTitle: '订单结果详情',
      orderInfoSection: '订单信息',
      paymentInfoSection: '付款信息',
      orderStatusLabel: '订单状态',
      orderOrderedAt: '下单时间',
      orderResultRunId: '执行 ID',
      orderResultExecutedAt: '执行时间',
      paymentMethod: '付款方式',
      paymentBankTransfer: '无存折转账（虚拟账户）',
      orderTotalAmount: '订单总额',
      orderProductName: '商品名称',
      orderDepositNotice: '尚未入账。请在 {deadline} 前向以下账号入账 {amount} 韩元，订单才会确认。',
    }

    // ─── 3. styles ─────────────────────────────────────────────────────────
    // Radius by role (docs/ui-radius.md): pills/dots full-round + corner-shape round,
    // compact controls R8, standard controls R12, grouped content R16, cards R20,
    // dialogs R28. Neutral borders are 0.5px hairlines; elevated surfaces use
    // border 0 + --dsw-elevation-*.

    const css = `
      .cpa-root { height: 100%; overflow-y: auto; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; }
      .cpa-inner { max-width: 1200px; margin: 0 auto; padding: calc(var(--dsh-frame-top-clearance, 0px) + 20px) 28px 48px; display: flex; flex-direction: column; gap: 16px; }
      .cpa-root button, .cpa-root input, .cpa-root select { font-family: inherit; }
      .cpa-root button:focus-visible, .cpa-root a:focus-visible, .cpa-root input:focus-visible, .cpa-root select:focus-visible, .cpa-root [role='button']:focus-visible { outline: 2px solid color-mix(in srgb, var(--dsw-alias-link) 70%, transparent); outline-offset: 1px; }

      /* header */
      .cpa-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
      .cpa-head-text { min-width: 0; }
      .cpa-head h1 { margin: 0; font-size: 20px; line-height: 28px; font-weight: 600; letter-spacing: -0.01em; }
      .cpa-head p { margin: 2px 0 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }
      .cpa-head-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .cpa-conn { display: inline-flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px; border-radius: 999px; corner-shape: round; border: 0.5px solid var(--dsw-alias-border-l4); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; white-space: nowrap; cursor: pointer; }
      .cpa-conn b { color: var(--dsw-alias-label-primary); font-weight: 500; }
      @media (hover: hover) { .cpa-conn:hover { background: var(--dsw-alias-interactive-bg-hover); } }

      /* status dot */
      .cpa-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; corner-shape: round; background: var(--dsw-alias-state-idle-primary); }
      .cpa-dot.ok { background: var(--dsw-alias-state-success-primary); }
      .cpa-dot.bad { background: var(--dsw-alias-state-error-primary); }
      .cpa-dot.warn { background: var(--dsw-alias-state-warn-primary); }
      .cpa-dot.run { background: var(--dsw-alias-link); }

      /* callout (one connection/notice banner) */
      .cpa-callout { display: flex; align-items: flex-start; gap: 12px; padding: 12px 14px; border-radius: var(--dsw-radius-lg); border: 1px solid color-mix(in srgb, var(--cpa-tone) 40%, transparent); background: color-mix(in srgb, var(--cpa-tone) 8%, transparent); --cpa-tone: var(--dsw-alias-label-tertiary); }
      .cpa-callout.warn { --cpa-tone: var(--dsw-alias-state-warn-primary); }
      .cpa-callout.bad { --cpa-tone: var(--dsw-alias-state-error-primary); }
      .cpa-callout.ok { --cpa-tone: var(--dsw-alias-state-success-primary); }
      .cpa-callout.info { --cpa-tone: var(--dsw-alias-link); }
      .cpa-callout-icon { flex: none; width: 20px; height: 20px; display: inline-flex; align-items: center; justify-content: center; color: var(--cpa-tone); }
      .cpa-callout-body { flex: 1; min-width: 0; }
      .cpa-callout-title { font-weight: 600; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-primary); }
      .cpa-callout-text { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
      .cpa-callout-actions { flex: none; display: flex; align-items: center; gap: 6px; }

      /* segmented tabs: outer R16, 4px inset, R12 segments */
      .cpa-tabs { display: inline-flex; align-self: flex-start; gap: 2px; padding: 4px; border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-interactive-bg-hover); flex-wrap: wrap; }
      .cpa-tab { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 14px; border: 0; border-radius: var(--dsw-radius-md); background: transparent; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; cursor: pointer; }
      @media (hover: hover) { .cpa-tab:hover { color: var(--dsw-alias-label-primary); } }
      .cpa-tab.active { background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-primary); font-weight: 600; box-shadow: var(--dsw-elevation-panel); }
      .cpa-tab-count { min-width: 18px; height: 18px; padding: 0 5px; box-sizing: border-box; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 18px; font-weight: 500; text-align: center; font-variant-numeric: tabular-nums; }

      /* cards */
      .cpa-card { border-radius: var(--dsw-radius-xl); border: 0.5px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l4)); background: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2)); padding: 18px 20px 20px; min-width: 0; }
      .cpa-card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; min-height: 28px; }
      .cpa-card-head h2 { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; }
      .cpa-card-desc { margin: -8px 0 16px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
      .cpa-muted { color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }

      /* buttons: md H36/R12, default H32/R12, sm H28/R8 */
      .cpa-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; box-sizing: border-box; height: 32px; padding: 0 12px; border-radius: var(--dsw-radius-md); border: 0.5px solid transparent; font-size: 13px; line-height: 20px; font-weight: 500; white-space: nowrap; cursor: pointer; text-decoration: none; background: transparent; color: var(--dsw-alias-label-primary); }
      .cpa-btn.md { height: 36px; padding: 0 16px; }
      .cpa-btn.sm { height: 28px; padding: 0 10px; border-radius: var(--dsw-radius-sm); font-size: 12px; line-height: 18px; }
      .cpa-btn.block { width: 100%; }
      .cpa-btn.primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); font-weight: 600; }
      .cpa-btn.secondary { background: var(--dsw-alias-bg-layer-1); border-color: var(--dsw-alias-border-l4); }
      .cpa-btn.ghost { color: var(--dsw-alias-label-secondary); }
      .cpa-btn.danger { color: var(--dsw-alias-state-error-primary); }
      .cpa-btn.danger-solid { background: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-label-on-color); font-weight: 600; }
      @media (hover: hover) {
        .cpa-btn.primary:hover { background: var(--dsw-alias-button-primary-hover); }
        .cpa-btn.secondary:hover, .cpa-btn.ghost:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
        .cpa-btn.danger:hover { background: var(--dsw-alias-interactive-bg-hover-danger); }
        .cpa-btn.danger-solid:hover { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 88%, var(--dsw-alias-label-primary)); }
      }
      .cpa-btn[disabled], .cpa-icon-btn[disabled], .cpa-link-btn[disabled] { opacity: .45; cursor: default; }
      .cpa-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }
      @media (hover: hover) { .cpa-icon-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); } .cpa-icon-btn.danger:hover { background: var(--dsw-alias-interactive-bg-hover-danger); color: var(--dsw-alias-state-error-primary); } }
      .cpa-link-btn { display: inline-flex; align-items: center; gap: 4px; padding: 0; border: 0; background: transparent; color: var(--dsw-alias-link); font-size: 12px; line-height: 18px; font-weight: 500; cursor: pointer; text-decoration: none; }
      @media (hover: hover) { .cpa-link-btn:hover { text-decoration: underline dotted; text-underline-offset: 3px; } }
      .cpa-spin { width: 14px; height: 14px; box-sizing: border-box; border-radius: 50%; corner-shape: round; border: 2px solid color-mix(in srgb, currentColor 25%, transparent); border-top-color: currentColor; animation: cpa-spin .8s linear infinite; flex: none; }
      @keyframes cpa-spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) { .cpa-spin { animation: none; } }

      /* form */
      .cpa-field { margin-bottom: 14px; }
      .cpa-label { display: flex; align-items: center; gap: 4px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); margin-bottom: 6px; font-weight: 500; }
      .cpa-req { color: var(--dsw-alias-state-error-primary); }
      .cpa-hint { margin-top: 6px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
      .cpa-input, .cpa-select { width: 100%; box-sizing: border-box; height: 36px; border: 0.5px solid var(--dsw-alias-border-l4); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border-radius: var(--dsw-radius-md); padding: 0 12px; font-size: 13px; line-height: 20px; outline: none; }
      .cpa-input::placeholder { color: var(--dsw-alias-label-tertiary); }
      .cpa-input:focus, .cpa-select:focus { border-color: var(--dsw-alias-border-selected); box-shadow: 0 0 0 3px var(--dsw-alias-interactive-bg-hover); }
      .cpa-input.mono { font-family: var(--ds-font-family-code); font-size: 12px; }
      .cpa-row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      .cpa-store { position: relative; }
      .cpa-store-selected { display: flex; align-items: center; gap: 8px; height: 36px; box-sizing: border-box; padding: 0 6px 0 12px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); cursor: pointer; }
      .cpa-store-selected b { font-weight: 600; }
      .cpa-store-selected .cpa-muted { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
      .cpa-store-menu { position: absolute; z-index: 30; left: 0; right: 0; top: calc(100% + 4px); max-height: 260px; overflow-y: auto; border: 0; border-radius: var(--dsw-radius-lg); padding: 4px; background: var(--dsw-alias-bg-layer-3); box-shadow: var(--dsw-elevation-prominent); }
      .cpa-store-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; height: 32px; padding: 0 10px; border-radius: var(--dsw-radius-md); cursor: pointer; font-size: 13px; }
      .cpa-store-row.active { background: var(--dsw-alias-interactive-bg-hover); }
      @media (hover: hover) { .cpa-store-row:hover { background: var(--dsw-alias-interactive-bg-hover); } }
      .cpa-store-name { font-weight: 600; }
      .cpa-store-meta { color: var(--dsw-alias-label-tertiary); font-size: 12px; font-variant-numeric: tabular-nums; }
      .cpa-store-empty { padding: 8px 10px; color: var(--dsw-alias-label-tertiary); font-size: 12px; }
      .cpa-stepper { display: inline-flex; align-items: center; height: 36px; box-sizing: border-box; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); padding: 0 4px; gap: 2px; }
      .cpa-stepper input { width: 40px; height: 28px; border: 0; background: transparent; color: var(--dsw-alias-label-primary); text-align: center; font-size: 13px; outline: none; font-variant-numeric: tabular-nums; }
      .cpa-summary-box { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-interactive-bg-hover); margin: 4px 0 14px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
      .cpa-summary-box .cpa-tag { display: inline-flex; align-items: center; height: 22px; padding: 0 8px; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-bg-layer-1); border: 0.5px solid var(--dsw-alias-border-l3); color: var(--dsw-alias-label-primary); }
      .cpa-summary-box .cpa-tag.off { color: var(--dsw-alias-label-tertiary); text-decoration: line-through; }
      .cpa-summary-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .cpa-summary-tags { display: flex; flex-wrap: wrap; gap: 6px; }
      .cpa-safe { display: flex; align-items: center; gap: 6px; margin-top: 10px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); justify-content: center; }
      .cpa-safe.cpa-order-note { color: var(--dsw-alias-state-warn-label); }
      .cpa-error { display: flex; gap: 8px; align-items: flex-start; margin-bottom: 14px; padding: 8px 12px; border-radius: var(--dsw-radius-md); border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 40%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 18px; }

      /* single test layout */
      .cpa-single { display: grid; grid-template-columns: minmax(320px, 380px) minmax(0, 1fr); grid-template-rows: auto 1fr; grid-template-areas: 'form run' 'hist run'; gap: 16px; align-items: start; }
      .cpa-area-form { grid-area: form; }
      .cpa-area-run { grid-area: run; }
      .cpa-area-hist { grid-area: hist; }
      .cpa-col { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
      @media (max-width: 960px) { .cpa-single { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; grid-template-areas: 'form' 'run' 'hist'; } }

      /* status chip */
      .cpa-chip { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 8px; border-radius: 999px; corner-shape: round; font-size: 12px; line-height: 18px; font-weight: 500; white-space: nowrap; background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); }
      .cpa-chip .cpa-dot { width: 6px; height: 6px; }
      .cpa-chip.ok { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent); color: var(--dsw-alias-state-success-primary); }
      .cpa-chip.bad { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); color: var(--dsw-alias-state-error-primary); }
      .cpa-chip.warn { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, transparent); color: var(--dsw-alias-state-warn-label); }
      .cpa-chip.run { background: color-mix(in srgb, var(--dsw-alias-link) 14%, transparent); color: var(--dsw-alias-link); }

      /* run panel */
      .cpa-run-meta { display: flex; align-items: center; gap: 10px; color: var(--dsw-alias-label-tertiary); font-size: 12px; font-variant-numeric: tabular-nums; }
      .cpa-run-target { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: -6px 0 14px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
      .cpa-run-target b { color: var(--dsw-alias-label-primary); font-weight: 600; }
      .cpa-run-target .mono { font-family: var(--ds-font-family-code); font-size: 11.5px; }
      .cpa-steps { display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); margin: 0 0 16px; }
      @media (max-width: 620px) { .cpa-steps { grid-template-columns: repeat(4, minmax(0, 1fr)); row-gap: 12px; } }
      .cpa-step { position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); text-align: center; min-width: 0; }
      .cpa-step::before { content: ''; position: absolute; top: 11px; left: calc(-50% + 14px); right: calc(50% + 14px); height: 2px; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-border-l3); }
      .cpa-step.first::before { display: none; }
      .cpa-step.done::before, .cpa-step.active::before, .cpa-step.fail::before { background: var(--dsw-alias-state-success-primary); }
      .cpa-step-num { width: 24px; height: 24px; box-sizing: border-box; border-radius: 50%; corner-shape: round; border: 1.5px solid var(--dsw-alias-border-l4); display: inline-flex; align-items: center; justify-content: center; font-size: 11px; line-height: 1; font-weight: 600; background: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2)); font-variant-numeric: tabular-nums; }
      .cpa-step.done { color: var(--dsw-alias-label-secondary); }
      .cpa-step.done .cpa-step-num { border-color: var(--dsw-alias-state-success-primary); background: var(--dsw-alias-state-success-primary); color: var(--dsw-alias-label-on-color); }
      .cpa-step.active { color: var(--dsw-alias-label-primary); font-weight: 600; }
      .cpa-step.active .cpa-step-num { border-color: var(--dsw-alias-link); color: var(--dsw-alias-link); box-shadow: 0 0 0 4px color-mix(in srgb, var(--dsw-alias-link) 16%, transparent); }
      .cpa-step.fail { color: var(--dsw-alias-state-error-primary); font-weight: 600; }
      .cpa-step.fail .cpa-step-num { border-color: var(--dsw-alias-state-error-primary); background: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-label-on-color); }
      .cpa-step-label { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

      .cpa-outcome { border-radius: var(--dsw-radius-lg); padding: 14px 16px; margin-bottom: 16px; border: 1px solid color-mix(in srgb, var(--cpa-tone) 40%, transparent); background: color-mix(in srgb, var(--cpa-tone) 7%, transparent); --cpa-tone: var(--dsw-alias-state-success-primary); }
      .cpa-outcome.bad { --cpa-tone: var(--dsw-alias-state-error-primary); }
      .cpa-outcome.warn { --cpa-tone: var(--dsw-alias-state-warn-primary); }
      .cpa-outcome-head { display: flex; align-items: flex-start; gap: 10px; }
      .cpa-outcome-head > svg { flex: none; color: var(--cpa-tone); margin-top: 1px; }
      .cpa-outcome-title { font-weight: 600; font-size: 14px; line-height: 20px; overflow-wrap: anywhere; }
      .cpa-outcome-sub { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); margin-top: 2px; }
      .cpa-outcome-body { margin: 10px 0 0 30px; display: flex; flex-direction: column; gap: 8px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
      .cpa-kv { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 12px; }
      .cpa-kv dt { color: var(--dsw-alias-label-tertiary); }
      .cpa-kv .mono { font-family: var(--ds-font-family-code); font-size: 12px; }
      .cpa-kv dd { margin: 0; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
      .cpa-url { color: var(--dsw-alias-link); font-weight: 500; text-decoration: none; word-break: break-all; }
      @media (hover: hover) { .cpa-url:hover { text-decoration: underline dotted; text-underline-offset: 3px; } }
      .cpa-next { padding: 8px 10px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
      .cpa-next b { display: block; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); font-weight: 500; margin-bottom: 2px; }
      .cpa-outcome-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .cpa-order-box { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border-radius: var(--dsw-radius-md); border: 1px solid color-mix(in srgb, var(--dsw-alias-state-success-primary) 35%, transparent); background: var(--dsw-alias-bg-layer-1); }
      .cpa-order-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .cpa-order-head b { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
      .cpa-order-account { font-family: var(--ds-font-family-code); font-size: 18px; line-height: 26px; font-weight: 700; color: var(--dsw-alias-label-primary); letter-spacing: 0.01em; user-select: all; overflow-wrap: anywhere; }
      .cpa-order-meta { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }

      .cpa-shots { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 10px; }
      .cpa-shot { margin: 0; padding: 0; border: 0; background: transparent; text-align: left; cursor: zoom-in; color: inherit; min-width: 0; }
      .cpa-shot img { width: 100%; aspect-ratio: 16 / 10; object-fit: cover; object-position: top; border-radius: var(--dsw-radius-md); border: 0.5px solid var(--dsw-alias-border-l4); display: block; background: var(--dsw-alias-bg-module-platform); }
      .cpa-shot span { display: block; margin-top: 4px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      @media (hover: hover) { .cpa-shot:hover img { border-color: var(--dsw-alias-border-selected); } }

      .cpa-log-head { display: flex; align-items: center; justify-content: space-between; margin: 0 0 8px; }
      .cpa-log-head h3 { margin: 0; font-size: 13px; line-height: 20px; font-weight: 600; }
      .cpa-log { max-height: 300px; min-height: 96px; overflow-y: auto; border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-module-platform); padding: 10px 12px; font-family: var(--ds-font-family-code); font-size: 11.5px; line-height: 19px; }
      .cpa-log.empty { min-height: 0; display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-tertiary); font-family: inherit; font-size: 12px; height: 56px; }
      .cpa-log-line { display: flex; gap: 10px; white-space: pre-wrap; word-break: break-word; }
      .cpa-log-line .t { color: var(--dsw-alias-label-tertiary); flex: none; font-variant-numeric: tabular-nums; }
      .cpa-log-line .m { color: var(--dsw-alias-label-secondary); }
      .cpa-log-line.ok .m { color: var(--dsw-alias-state-success-primary); }
      .cpa-log-line.warn .m { color: var(--dsw-alias-state-warn-label); }
      .cpa-log-line.error .m { color: var(--dsw-alias-state-error-primary); }
      .cpa-log-line.step { margin-top: 4px; }
      .cpa-log-line.step:first-child { margin-top: 0; }
      .cpa-log-line.step .m { color: var(--dsw-alias-label-primary); font-weight: 600; }

      .cpa-empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 6px; padding: 36px 20px; color: var(--dsw-alias-label-secondary); }
      .cpa-empty-state .cpa-empty-icon { width: 44px; height: 44px; border-radius: var(--dsw-radius-lg); display: inline-flex; align-items: center; justify-content: center; background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-tertiary); margin-bottom: 6px; }
      .cpa-empty-state b { color: var(--dsw-alias-label-primary); font-size: 14px; line-height: 20px; font-weight: 600; }
      .cpa-empty-state p { margin: 0; max-width: 420px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
      .cpa-empty-state .cpa-empty-actions { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; justify-content: center; }

      /* history */
      .cpa-history-list { display: flex; flex-direction: column; gap: 2px; margin: 0 -8px; }
      .cpa-history-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 8px; border-radius: var(--dsw-radius-md); cursor: pointer; border: 0; background: transparent; text-align: left; color: inherit; font-size: 12px; line-height: 18px; }
      @media (hover: hover) { .cpa-history-row:hover { background: var(--dsw-alias-interactive-bg-hover); } }
      .cpa-history-row.active { background: var(--dsw-alias-interactive-bg-active); }
      .cpa-history-main { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cpa-history-main b { font-weight: 600; margin-right: 6px; }
      .cpa-history-sub { color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; white-space: nowrap; }

      /* toolbar */
      .cpa-toolbar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 14px; }
      .cpa-toolbar-title { display: flex; flex-direction: column; min-width: 0; margin-right: auto; }
      .cpa-toolbar-title b { font-size: 15px; line-height: 22px; font-weight: 600; }
      .cpa-toolbar-title span { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
      .cpa-sep { width: 0.5px; height: 20px; background: var(--dsw-alias-border-l4); margin: 0 2px; }
      .cpa-toast { position: fixed; z-index: 1100; left: 50%; bottom: 28px; transform: translateX(-50%); display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-toast-bg); color: var(--dsw-alias-toast-label); font-size: 13px; line-height: 20px; box-shadow: var(--dsw-elevation-prominent); pointer-events: none; }
      .cpa-toast.bad svg { color: var(--dsw-alias-state-error-primary); }
      .cpa-dirty { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-warn-label); }

      /* plan + batch strip */
      .cpa-strip { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 10px 14px; border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-interactive-bg-hover); margin-bottom: 12px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
      .cpa-strip b { color: var(--dsw-alias-label-primary); font-weight: 600; font-size: 13px; }
      .cpa-strip input[type='time'] { height: 28px; box-sizing: border-box; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 12px; padding: 0 8px; }
      .cpa-strip input[type='time'][disabled] { opacity: .5; }
      .cpa-strip .cpa-grow { flex: 1; }
      .cpa-progress { flex: 1; min-width: 120px; height: 6px; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-border-l2); overflow: hidden; display: flex; }
      .cpa-progress i { display: block; height: 100%; background: var(--dsw-alias-state-success-primary); }
      .cpa-progress i.bad { background: var(--dsw-alias-state-error-primary); }

      /* switch */
      .cpa-switch { position: relative; display: inline-flex; align-items: center; gap: 10px; cursor: pointer; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-primary); }
      .cpa-switch input { position: absolute; opacity: 0; width: 1px; height: 1px; }
      .cpa-switch-track { flex: none; position: relative; width: 32px; height: 18px; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-border-l4); transition: background var(--ds-transition-duration-fast, .1s); }
      .cpa-switch-track::after { content: ''; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; corner-shape: round; background: var(--dsw-alias-switch-thumb); box-shadow: 0 1px 2px rgba(0, 0, 0, .2); transition: transform var(--ds-transition-duration-fast, .1s); }
      .cpa-switch input:checked + .cpa-switch-track { background: var(--dsw-alias-brand-primary); }
      .cpa-switch input:checked + .cpa-switch-track::after { transform: translateX(14px); background: var(--dsw-alias-label-primary-foreground); }
      .cpa-switch input:focus-visible + .cpa-switch-track { outline: 2px solid color-mix(in srgb, var(--dsw-alias-link) 70%, transparent); outline-offset: 2px; }
      .cpa-switch input:disabled + .cpa-switch-track { opacity: .5; }

      /* tables */
      .cpa-table-wrap { overflow: auto; max-height: max(360px, calc(100vh - 320px)); border-radius: var(--dsw-radius-lg); border: 0.5px solid var(--dsw-alias-border-l4); background: var(--dsw-alias-bg-layer-1); }
      .cpa-table { width: 100%; min-width: 880px; border-collapse: separate; border-spacing: 0; table-layout: fixed; font-size: 13px; line-height: 20px; }
      .cpa-table th { position: sticky; top: 0; z-index: 2; background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-tertiary); font-weight: 500; font-size: 12px; line-height: 18px; text-align: left; padding: 8px 10px; border-bottom: 0.5px solid var(--dsw-alias-border-l4); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .cpa-table td { padding: 6px 10px; border-bottom: 0.5px solid var(--dsw-alias-border-l2); vertical-align: middle; height: 32px; }
      .cpa-table tbody tr:last-child td { border-bottom: 0; }
      @media (hover: hover) { .cpa-table tbody tr:hover td { background: var(--dsw-alias-interactive-bg-hover); } }
      .cpa-table td.num, .cpa-table th.num { text-align: right; font-variant-numeric: tabular-nums; }
      .cpa-table td.center, .cpa-table th.center { text-align: center; }
      .cpa-table td.idx { color: var(--dsw-alias-label-tertiary); text-align: center; font-variant-numeric: tabular-nums; font-size: 12px; }
      .cpa-table .mono { font-family: var(--ds-font-family-code); font-size: 12px; font-variant-numeric: tabular-nums; }
      .cpa-table .ellipsis { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cpa-table .sub { display: block; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cpa-cell { width: 100%; box-sizing: border-box; height: 28px; border: 0.5px solid transparent; background: transparent; color: var(--dsw-alias-label-primary); font-size: 13px; padding: 0 8px; margin: 0 -8px; border-radius: var(--dsw-radius-sm); outline: none; }
      .cpa-cell.mono { font-family: var(--ds-font-family-code); font-size: 12px; }
      .cpa-cell.qty { text-align: center; margin: 0; }
      .cpa-cell::placeholder { color: var(--dsw-alias-label-tertiary); }
      @media (hover: hover) { .cpa-cell:hover { border-color: var(--dsw-alias-border-l4); background: var(--dsw-alias-bg-layer-1); } }
      .cpa-cell:focus { border-color: var(--dsw-alias-border-selected); background: var(--dsw-alias-bg-layer-1); box-shadow: 0 0 0 3px var(--dsw-alias-interactive-bg-hover); }
      .cpa-row-actions { display: inline-flex; gap: 2px; justify-content: flex-end; width: 100%; }
      @media (hover: hover) {
        .cpa-row-actions { opacity: 0; }
        .cpa-table tr:hover .cpa-row-actions, .cpa-table tr:focus-within .cpa-row-actions { opacity: 1; }
      }
      .cpa-reason { display: flex; flex-direction: column; min-width: 0; }
      .cpa-reason .ellipsis { color: var(--dsw-alias-label-primary); }
      .cpa-agent { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; white-space: nowrap; }
      .cpa-agent.ok svg { color: var(--dsw-alias-state-success-primary); }
      .cpa-agent.bad svg { color: var(--dsw-alias-state-error-primary); }
      .cpa-shot-btn { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 8px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 12px; cursor: pointer; white-space: nowrap; }
      @media (hover: hover) { .cpa-shot-btn:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); } }

      /* filter segmented control: outer R12, 4px inset, R8 segments */
      .cpa-seg { display: inline-flex; gap: 2px; padding: 3px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-interactive-bg-hover); }
      .cpa-seg button { height: 26px; padding: 0 10px; border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
      .cpa-seg button.active { background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-primary); font-weight: 600; box-shadow: var(--dsw-elevation-panel); }
      .cpa-seg button .n { color: var(--dsw-alias-label-tertiary); font-weight: 400; font-variant-numeric: tabular-nums; }

      /* settings */
      .cpa-settings { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
      @media (max-width: 900px) { .cpa-settings { grid-template-columns: minmax(0, 1fr); } }
      .cpa-set-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 0; border-bottom: 0.5px solid var(--dsw-alias-border-l2); }
      .cpa-set-row:last-child { border-bottom: 0; padding-bottom: 0; }
      .cpa-set-row:first-of-type { padding-top: 0; }
      .cpa-set-text { min-width: 0; }
      .cpa-set-text b { display: block; font-weight: 500; font-size: 13px; line-height: 20px; }
      .cpa-set-text span { display: block; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
      .cpa-set-row .cpa-select { width: 120px; flex: none; }
      .cpa-set-block { padding: 12px 0; border-bottom: 0.5px solid var(--dsw-alias-border-l2); }
      .cpa-set-block:last-child { border-bottom: 0; padding-bottom: 0; }
      .cpa-zf-state { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-interactive-bg-hover); margin-bottom: 4px; }
      .cpa-zf-state .cpa-set-text { flex: 1; }
      .cpa-savebar { position: sticky; bottom: 12px; z-index: 5; display: flex; align-items: center; justify-content: flex-end; gap: 12px; padding: 10px 12px 10px 16px; border-radius: var(--dsw-radius-xl); background: var(--dsw-alias-bg-layer-3); box-shadow: var(--dsw-elevation-prominent); border: 0; }
      .cpa-savebar .cpa-dirty, .cpa-savebar .cpa-muted { margin-right: auto; }

      /* modal + dialogs: translucent dark mask without blur, elevated R28 surface */
      .cpa-modal { position: fixed; inset: 0; z-index: 1000; background: var(--dsw-alias-bg-mask-1); display: flex; align-items: center; justify-content: center; padding: 24px; }
      .cpa-dialog { width: min(520px, 94vw); box-sizing: border-box; display: flex; flex-direction: column; gap: 14px; padding: 20px 22px 20px; border-radius: var(--dsw-radius-panel); border: 0; background: var(--dsw-alias-bg-layer-3); box-shadow: var(--dsw-elevation-prominent); }
      .cpa-dialog-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
      .cpa-dialog-head h3 { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; }
      .cpa-dialog-desc { margin: 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
      .cpa-dialog-desc b { color: var(--dsw-alias-label-primary); font-weight: 600; }
      .cpa-dialog-actions { display: flex; gap: 8px; align-items: center; justify-content: flex-end; flex-wrap: wrap; }
      .cpa-dialog-error { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-error-primary); }
      .cpa-order-dialog { width: min(760px, 94vw); max-height: calc(100vh - 48px); overflow-y: auto; overscroll-behavior: contain; gap: 14px; }
      .cpa-order-result-status { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .cpa-order-result-id { font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
      .cpa-order-notice { padding: 10px 12px; border-radius: var(--dsw-radius-md); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; }
      .cpa-order-detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: start; }
      .cpa-order-detail-section { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 12px 14px; border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-interactive-bg-hover); }
      .cpa-order-detail-section h4 { margin: 0; font-size: 13px; line-height: 20px; font-weight: 600; color: var(--dsw-alias-label-primary); }
      .cpa-order-detail-section .cpa-kv { gap: 6px 12px; font-size: 12px; line-height: 18px; }
      .cpa-order-result-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; font-size: 12px; line-height: 18px; }
      .cpa-order-result-foot .cpa-url { margin-left: auto; }
      @media (max-width: 680px) { .cpa-order-detail-grid { grid-template-columns: 1fr; } .cpa-order-dialog { padding: 16px; } }
      .cpa-up-step { display: flex; flex-direction: column; gap: 8px; }
      .cpa-up-step > b { font-size: 12px; line-height: 18px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
      .cpa-drop { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 20px 16px; border-radius: var(--dsw-radius-lg); border: 1px dashed var(--dsw-alias-border-l4); background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; text-align: center; cursor: pointer; }
      .cpa-drop.over { border-color: var(--dsw-alias-link); background: color-mix(in srgb, var(--dsw-alias-link) 8%, transparent); }
      .cpa-drop.has-file { color: var(--dsw-alias-label-primary); }
      .cpa-drop.has-file b { font-weight: 600; word-break: break-all; }
      .cpa-viewer { width: min(1120px, 94vw); max-height: 92vh; box-sizing: border-box; display: flex; flex-direction: column; gap: 12px; padding: 14px 16px 16px; border-radius: var(--dsw-radius-panel); border: 0; background: var(--dsw-alias-bg-layer-3); box-shadow: var(--dsw-elevation-prominent); }
      .cpa-viewer-head { display: flex; align-items: center; gap: 10px; }
      .cpa-viewer-head b { font-size: 14px; line-height: 20px; font-weight: 600; }
      .cpa-viewer-head .cpa-muted { margin-right: auto; font-variant-numeric: tabular-nums; }
      .cpa-viewer-stage { position: relative; flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-module-platform); overflow: hidden; }
      .cpa-viewer-stage img { display: block; max-width: 100%; max-height: calc(92vh - 190px); object-fit: contain; }
      .cpa-viewer-nav { position: absolute; top: 50%; transform: translateY(-50%); width: 36px; height: 36px; border-radius: 50%; corner-shape: round; border: 0; background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-primary); box-shadow: var(--dsw-elevation-panel); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
      .cpa-viewer-nav.prev { left: 12px; }
      .cpa-viewer-nav.next { right: 12px; }
      .cpa-thumbs { display: flex; gap: 8px; overflow-x: auto; padding: 2px; }
      .cpa-thumb { flex: none; display: flex; flex-direction: column; gap: 4px; width: 104px; padding: 0; border: 0; background: transparent; cursor: pointer; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; text-align: left; }
      .cpa-thumb img { width: 104px; height: 64px; object-fit: cover; object-position: top; border-radius: var(--dsw-radius-sm); border: 0.5px solid var(--dsw-alias-border-l4); display: block; }
      .cpa-thumb span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cpa-thumb.active { color: var(--dsw-alias-label-primary); font-weight: 600; }
      .cpa-thumb.active img { outline: 2px solid var(--dsw-alias-link); outline-offset: 1px; }
    `

    // ─── helpers ────────────────────────────────────────────────────────────

    function formatElapsed(seconds) {
      const total = Math.max(0, Math.floor(Number(seconds) || 0))
      const minutes = Math.floor(total / 60)
      const rest = total % 60
      return `${minutes}:${String(rest).padStart(2, '0')}`
    }

    function formatDateTime(value) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      const pad = (number) => String(number).padStart(2, '0')
      return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    function readReloadTab() {
      try {
        const value = window.sessionStorage.getItem(RELOAD_TAB_KEY)
        return TAB_IDS.includes(value) ? value : 'single'
      } catch { return 'single' }
    }

    function takeReloadResumeFlag() {
      try {
        const pending = window.sessionStorage.getItem(RELOAD_RESUME_KEY) === '1'
        window.sessionStorage.removeItem(RELOAD_RESUME_KEY)
        return pending
      } catch { return false }
    }

    function formatAgentNotice(notice) {
      if (!notice || !notice.at) return ''
      const date = new Date(notice.at)
      if (Number.isNaN(date.getTime())) return ''
      const pad = (number) => String(number).padStart(2, '0')
      const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
      const session = String(notice.sessionId || '').replace(/^session-/, '').slice(0, 8)
      return `${time}${session ? ` ${session}` : ''}`
    }

    function normalizeRows(rows) {
      return (Array.isArray(rows) ? rows : []).map((row, index) => ({
        id: row?.id || `req-${Date.now()}-${index}`,
        store: String(row?.store ?? ''),
        keyword: String(row?.keyword ?? ''),
        product: String(row?.product ?? ''),
        item: String(row?.item ?? ''),
        quantity: Number(row?.quantity) || 1,
        status: String(row?.status ?? 'idle'),
        message: String(row?.message ?? ''),
        last_run_id: row?.last_run_id ? String(row.last_run_id) : '',
        updated_at: row?.updated_at ? String(row.updated_at) : '',
      }))
    }

    function normalizeLogs(input) {
      if (!Array.isArray(input)) return []
      return input.map((entry, index) => {
        if (typeof entry === 'string') {
          const match = /^(\d{2}:\d{2}:\d{2})\s+(.*)$/.exec(entry)
          return { seq: index + 1, t: match ? match[1] : '', level: 'info', msg: match ? match[2] : entry }
        }
        return {
          seq: typeof entry.seq === 'number' ? entry.seq : index + 1,
          t: entry.t || '',
          level: entry.level || 'info',
          msg: entry.msg || '',
        }
      })
    }

    function statusMeta(status) {
      switch (status) {
        case 'succeeded': return { tone: 'ok', key: 'succeeded' }
        case 'failed': return { tone: 'bad', key: 'failed' }
        case 'cancelled': return { tone: 'warn', key: 'cancelled' }
        case 'cancelling': return { tone: 'warn', key: 'cancelling' }
        case 'running': return { tone: 'run', key: 'running' }
        case 'queued': return { tone: 'run', key: 'queued' }
        default: return { tone: '', key: 'idle' }
      }
    }

    // 站斧 WebDriver 포트 연결 실패(일반 모드로 켜졌거나 꺼짐)인지 판단한다.
    function isZhanfuConnError(error) {
      if (!error) return false
      if (error.code === 'ZHANFU_UNREACHABLE') return true
      const text = typeof error === 'string' ? error : `${error.message || ''} ${error.hint || ''}`
      return /ECONNREFUSED|연결할 수 없습니다|연결 실패|无法连接站斧|WebDriver 모드로 실행/.test(text)
    }

    function errorText(error) {
      return error ? [error.message, error.hint].filter(Boolean).join(' — ') : ''
    }

    function shotsOf(entry) {
      const res = entry && entry.result
      if (res && Array.isArray(res.screenshots) && res.screenshots.length) return res.screenshots
      return (entry && Array.isArray(entry.artifacts)) ? entry.artifacts : []
    }

    function shotUrl(runId, name) {
      return `${BASE}/api/runs/${runId}/screenshot/${name}`
    }

    // ─── 4. icons and small components ─────────────────────────────────────

    const ICONS = {
      check: 'M5 12.5l4.2 4.2L19 7',
      x: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
      plus: 'M12 5v14M5 12h14',
      minus: 'M5 12h14',
      play: 'M8 5.8v12.4a.8.8 0 0 0 1.2.7l10-6.2a.8.8 0 0 0 0-1.4l-10-6.2A.8.8 0 0 0 8 5.8z',
      stop: 'M7 7h10v10H7z',
      refresh: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4',
      upload: 'M12 15.5V4.5M7.5 9L12 4.5 16.5 9M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15',
      download: 'M12 4.5v11M7.5 11L12 15.5 16.5 11M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15',
      copy: 'M9 9h9.5v10.5H9zM15 9V5.5H5.5V15H9',
      trash: 'M5 7h14M10 4.5h4M7 7l.8 11.2a1.5 1.5 0 0 0 1.5 1.3h5.4a1.5 1.5 0 0 0 1.5-1.3L17 7M10.5 10.5v5.5M13.5 10.5v5.5',
      image: 'M4.5 6A1.5 1.5 0 0 1 6 4.5h12A1.5 1.5 0 0 1 19.5 6v12a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18zM4.5 15.5l4-4 4 4 2.5-2.5 4.5 4.5M15 9.2h.01',
      external: 'M13.5 4.5h6v6M19.5 4.5L11 13M17 13.5v4.5a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8.5A1.5 1.5 0 0 1 6 7h4.5',
      alert: 'M12 4.5L20.5 19h-17zM12 10v4M12 16.8h.01',
      alertCircle: 'M12 3.8a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 0 0 0-16.4zM12 8v4.5M12 15.8h.01',
      checkCircle: 'M12 3.8a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 0 0 0-16.4zM8.3 12.2l2.6 2.6 4.8-5',
      info: 'M12 3.8a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 0 0 0-16.4zM12 11v5M12 7.8h.01',
      chevronLeft: 'M14.5 6l-6 6 6 6',
      chevronRight: 'M9.5 6l6 6-6 6',
      chevronDown: 'M6 9.5l6 6 6-6',
      shield: 'M12 3.8l6.8 2.6v5c0 4.2-2.9 7.6-6.8 8.8-3.9-1.2-6.8-4.6-6.8-8.8v-5zM9 12l2.2 2.2L15.2 10',
      clock: 'M12 3.8a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 0 0 0-16.4zM12 7.5V12l3 2',
      table: 'M4.5 6A1.5 1.5 0 0 1 6 4.5h12A1.5 1.5 0 0 1 19.5 6v12a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18zM4.5 9.5h15M4.5 14.5h15M10 9.5v10',
      list: 'M9 7h10.5M9 12h10.5M9 17h10.5M4.5 7h.01M4.5 12h.01M4.5 17h.01',
      bolt: 'M13 3.5L5.5 13.5H12l-1 7 7.5-10H12z',
      doc: 'M7 3.5h7l4.5 4.5v11A1.5 1.5 0 0 1 17 20.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5zM13.5 3.5V8.5h5M8.5 12.5h7M8.5 16h5',
      plug: 'M9 3.5v4M15 3.5v4M6.5 7.5h11V11a5.5 5.5 0 0 1-11 0zM12 16.5v4',
    }

    function Icon(props) {
      const size = props.size || 16
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none', 'aria-hidden': true,
        style: { display: 'block', flex: 'none' },
      }, h('path', {
        d: ICONS[props.name] || '', stroke: 'currentColor', strokeWidth: props.stroke || 1.6,
        strokeLinecap: 'round', strokeLinejoin: 'round',
        fill: props.name === 'play' ? 'currentColor' : 'none',
      }))
    }

    function PanelIcon(props) {
      const size = typeof props.size === 'number' ? props.size : 18
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none', 'aria-hidden': true,
        style: { display: 'block' },
      },
      h('path', {
        d: 'M3 4.2h2.1l2 10.1h9.8l2-7.1H6.2',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
      }),
      h('circle', { cx: 9.1, cy: 19, r: 1.35, fill: 'currentColor' }),
      h('circle', { cx: 16.2, cy: 19, r: 1.35, fill: 'currentColor' }),
      h('path', {
        d: 'M12.4 6.1l1.7 2.2h-1.3l1.7 2.4',
        stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    function Spinner() {
      return h('span', { className: 'cpa-spin', 'aria-hidden': true })
    }

    function StatusChip(props) {
      const info = statusMeta(props.status)
      const label = props.t(info.key)
      return h('span', { className: `cpa-chip ${info.tone}`, title: props.title || undefined },
        ['running', 'queued', 'cancelling'].includes(props.status) ? h(Spinner) : h('span', { className: `cpa-dot ${info.tone}` }),
        label)
    }

    function Switch(props) {
      return h('label', { className: 'cpa-switch' },
        h('input', {
          type: 'checkbox', role: 'switch', checked: Boolean(props.checked), disabled: props.disabled,
          'aria-label': props.label || undefined,
          onChange: (event) => props.onChange(event.target.checked),
        }),
        h('span', { className: 'cpa-switch-track' }),
        props.children || null)
    }

    function EmptyState(props) {
      return h('div', { className: 'cpa-empty-state' },
        h('span', { className: 'cpa-empty-icon' }, h(Icon, { name: props.icon || 'list', size: 22 })),
        h('b', null, props.title),
        props.desc ? h('p', null, props.desc) : null,
        props.actions ? h('div', { className: 'cpa-empty-actions' }, props.actions) : null)
    }

    function Modal(props) {
      const modalRef = useRef(null)
      const returnFocus = useRef(null)
      useEffect(() => {
        const modal = modalRef.current
        if (!modal) return undefined
        const active = document.activeElement
        returnFocus.current = active && typeof active.focus === 'function' ? active : null
        const focusable = () => Array.from(modal.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
          .filter((element) => typeof element.getClientRects !== 'function' || element.getClientRects().length > 0)
        const preferred = modal.querySelector('[data-modal-initial-focus]') || focusable()[0]
        if (preferred && typeof preferred.focus === 'function') preferred.focus()
        const onKeyDown = (event) => {
          if (event.key !== 'Tab') return
          const items = focusable()
          if (!items.length) { event.preventDefault(); return }
          const first = items[0]
          const last = items[items.length - 1]
          const current = document.activeElement
          if (event.shiftKey) {
            if (current === first || !modal.contains(current)) { event.preventDefault(); last.focus() }
          } else if (current === last || !modal.contains(current)) {
            event.preventDefault()
            first.focus()
          }
        }
        modal.addEventListener('keydown', onKeyDown)
        return () => {
          modal.removeEventListener('keydown', onKeyDown)
          const target = returnFocus.current
          if (target && target.isConnected) target.focus()
        }
      }, [])
      return h('div', {
        ref: modalRef,
        className: 'cpa-modal',
        onMouseDown: (event) => { if (event.target === event.currentTarget) props.onClose() },
      }, props.children)
    }

    // ─── 5. panel ──────────────────────────────────────────────────────────

    function CoupangPanel(props) {
      const t = typeof props.t === 'function'
        ? props.t
        : (key, params) => {
          const text = ko[key] ?? key
          if (!params) return text
          return String(text).replace(/\{(\w+)\}/g, (match, name) => (params[name] ?? match))
        }

      // connection / environment
      const [health, setHealth] = useState(null)
      const [healthError, setHealthError] = useState('')
      const [storeSyncing, setStoreSyncing] = useState(false)
      const [storeSyncError, setStoreSyncError] = useState('')
      const [updateInfo, setUpdateInfo] = useState(null)
      const [updateBusy, setUpdateBusy] = useState('')
      const [updateError, setUpdateError] = useState('')
      const [zhanfu, setZhanfu] = useState(null)
      const [confirmZhanfu, setConfirmZhanfu] = useState(false)
      const [zhanfuError, setZhanfuError] = useState('')
      const [zhanfuDismissed, setZhanfuDismissed] = useState('')
      const [zhanfuFetchError, setZhanfuFetchError] = useState('')
      // single test form
      const [storeQuery, setStoreQuery] = useState('')
      const [storeOpen, setStoreOpen] = useState(false)
      const [storeResults, setStoreResults] = useState([])
      const [storeLoading, setStoreLoading] = useState(false)
      const [storeActive, setStoreActive] = useState(0)
      const [store, setStore] = useState(null)
      const [keyword, setKeyword] = useState('')
      const [product, setProduct] = useState('')
      const [item, setItem] = useState('')
      const [quantity, setQuantity] = useState('1')
      const [starting, setStarting] = useState(false)
      const [formError, setFormError] = useState('')
      // current run view
      const [runId, setRunId] = useState(null)
      const [runParams, setRunParams] = useState(null)
      const [status, setStatus] = useState('idle')
      const [step, setStep] = useState(-1)
      const [logs, setLogs] = useState([])
      const [artifacts, setArtifacts] = useState([])
      const [result, setResult] = useState(null)
      const [runError, setRunError] = useState(null)
      const [elapsed, setElapsed] = useState(0)
      const [history, setHistory] = useState([])
      const [activeHistory, setActiveHistory] = useState(null)
      // tabs / data
      const [tab, setTab] = useState(readReloadTab)
      const [requests, setRequests] = useState([])
      const [requestsDirty, setRequestsDirty] = useState(false)
      const [settings, setSettings] = useState(null)
      const [savedSettings, setSavedSettings] = useState(null)
      const [plan, setPlan] = useState({ enabled: false, time: '09:00' })
      const [nextRun, setNextRun] = useState(null)
      const [batch, setBatch] = useState(null)
      const [results, setResults] = useState([])
      const [resultFilter, setResultFilter] = useState('all')
      const [savingFlag, setSavingFlag] = useState('')
      const [notice, setNotice] = useState(null)
      const [refreshing, setRefreshing] = useState(false)
      const [reloading, setReloading] = useState(false)
      const [pageError, setPageError] = useState('')
      const [settingsError, setSettingsError] = useState('')
      // dialogs
      const [viewer, setViewer] = useState(null)
      const [orderResult, setOrderResult] = useState(null)
      const [uploadOpen, setUploadOpen] = useState(false)
      const [uploadFile, setUploadFile] = useState(null)
      const [uploadError, setUploadError] = useState('')
      const [uploading, setUploading] = useState(false)
      const [dragOver, setDragOver] = useState(false)
      const [confirmDelete, setConfirmDelete] = useState(null)
      const [confirmReload, setConfirmReload] = useState(false)

      const zhanfuPromise = useRef(null)
      const refreshingRef = useRef(false)
      const zhanfuFailures = useRef(0)
      const requestsDirtyRef = useRef(false)
      const savedSettingsRef = useRef(null)
      const logRef = useRef(null)
      const logStick = useRef(true)
      const streamRef = useRef(null)
      const pollRef = useRef(null)
      const timerRef = useRef(null)
      const startedRef = useRef(0)
      const noticeTimer = useRef(null)
      const didDefaultStore = useRef(false)
      const storeInputRef = useRef(null)

      const markRequestsDirty = (dirty) => {
        requestsDirtyRef.current = dirty
        setRequestsDirty(dirty)
      }

      // ── data loading ──

      const closeStream = useCallback(() => {
        if (streamRef.current) {
          try { streamRef.current.close() } catch { /* ignore */ }
          streamRef.current = null
        }
        if (pollRef.current) {
          clearInterval(pollRef.current)
          pollRef.current = null
        }
      }, [])

      const stopTimer = useCallback(() => {
        if (timerRef.current) {
          clearInterval(timerRef.current)
          timerRef.current = null
        }
      }, [])

      const fetchHealth = useCallback(async () => {
        try {
          const response = await fetch(`${BASE}/api/health`, { headers: { accept: 'application/json' } })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const data = await response.json()
          setHealth(data)
          if (data.update) setUpdateInfo(data.update)
          setHealthError('')
          return true
        } catch (error) {
          setHealthError(String(error && error.message ? error.message : error))
          return false
        }
      }, [])

      const fetchUpdate = useCallback(async () => {
        try {
          const response = await fetch(`${BASE}/api/update`, { headers: { accept: 'application/json' } })
          if (!response.ok) return null
          const data = await response.json()
          if (data.update) setUpdateInfo(data.update)
          return data.update
        } catch { return null }
      }, [])

      const loadConfig = useCallback(async () => {
        let ok = true
        try {
          const [reqRes, setRes, planRes] = await Promise.all([
            fetch(`${BASE}/api/requests`),
            fetch(`${BASE}/api/settings`),
            fetch(`${BASE}/api/plan`),
          ])
          // 편집 중인(저장 안 한) 요청 행은 서버 값으로 덮어쓰지 않는다.
          if (reqRes.ok) {
            const rows = normalizeRows((await reqRes.json()).rows)
            if (!requestsDirtyRef.current) setRequests(rows)
          } else ok = false
          if (setRes.ok) {
            const loaded = (await setRes.json()).settings
            // 공통설정을 편집 중이면(저장된 값과 다르면) 다시 불러와도 덮어쓰지 않는다.
            const base = savedSettingsRef.current
            savedSettingsRef.current = loaded
            setSavedSettings(loaded)
            setSettings((previous) => (previous && base && JSON.stringify(previous) !== JSON.stringify(base) ? previous : loaded))
          } else ok = false
          if (planRes.ok) {
            const data = await planRes.json()
            setPlan(data.plan ?? { enabled: false, time: '09:00' })
            setNextRun(data.next_run ?? null)
          } else ok = false
        } catch { ok = false }
        return ok
      }, [])

      const loadResults = useCallback(async () => {
        try {
          const response = await fetch(`${BASE}/api/results?limit=100`)
          if (!response.ok) return false
          setResults((await response.json()).items ?? [])
          return true
        } catch { return false }
      }, [])

      const loadBatch = useCallback(async () => {
        try {
          const response = await fetch(`${BASE}/api/batch`)
          if (!response.ok) return false
          const data = await response.json()
          if (data.batch) setBatch(data.batch)
          return true
        } catch { return false }
      }, [])

      const fetchZhanfu = useCallback(async () => {
        // 이전 요청이 아직 끝나지 않았으면 겹쳐 보내지 않고 같은 요청을 기다린다
        // (응답 없는 요청이 쌓여 화면이 굳는 것 방지).
        if (zhanfuPromise.current) return zhanfuPromise.current
        const run = (async () => {
          const controller = new AbortController()
          const timer = setTimeout(() => controller.abort(), 10000)
          try {
            const response = await fetch(`${BASE}/api/zhanfu/status`, { headers: { accept: 'application/json' }, signal: controller.signal })
            if (!response.ok) {
              const failure = await response.json().catch(() => ({}))
              throw new Error([failure.error, failure.hint].filter(Boolean).join(' — ') || `HTTP ${response.status}`)
            }
            const data = await response.json()
            zhanfuFailures.current = 0
            setZhanfuFetchError('')
            setZhanfu(data)
            return data
          } catch (error) {
            zhanfuFailures.current += 1
            const reason = error && error.name === 'AbortError' ? 'timeout (10s)' : String(error && error.message ? error.message : error)
            // 한 번 실패는 흔하니 연속 2회부터 표시한다.
            if (zhanfuFailures.current >= 2) setZhanfuFetchError(reason)
            return null
          } finally {
            clearTimeout(timer)
          }
        })()
        zhanfuPromise.current = run
        try {
          return await run
        } finally {
          if (zhanfuPromise.current === run) zhanfuPromise.current = null
        }
      }, [])

      const fetchHistory = useCallback(async () => {
        try {
          const response = await fetch(`${BASE}/api/runs`, { headers: { accept: 'application/json' } })
          if (!response.ok) return false
          const data = await response.json()
          setHistory([...(data.live || []), ...(data.history || [])])
          return true
        } catch { return false }
      }, [])

      // ── actions ──

      const showNotice = (text, tone = 'ok') => {
        setNotice({ text, tone })
        if (noticeTimer.current) clearTimeout(noticeTimer.current)
        noticeTimer.current = setTimeout(() => setNotice(null), tone === 'bad' ? 4000 : 2500)
      }

      // 결과정보 툴바의 빠른 데이터 새로고침: 화면(브라우저 페이지)은 다시 읽지 않고
      // 연결 상태·요청·설정·플랜·결과·배치·기록만 다시 불러온다.
      // 저장하지 않은 요청 행과 공통설정 편집 내용은 loadConfig가 지켜 준다.
      const refreshData = async () => {
        if (refreshingRef.current) return
        refreshingRef.current = true
        if (noticeTimer.current) clearTimeout(noticeTimer.current)
        noticeTimer.current = null
        setNotice(null)
        setRefreshing(true)
        try {
          const [healthOk, historyOk, configOk, resultsOk, batchOk, zhanfuData] = await Promise.all([
            fetchHealth(), fetchHistory(), loadConfig(), loadResults(), loadBatch(), fetchZhanfu(),
          ])
          if (healthOk && historyOk && configOk && resultsOk && batchOk && zhanfuData !== null) {
            showNotice(t('refreshed'))
          } else {
            showNotice(t('refreshFailed'), 'bad')
          }
        } catch {
          showNotice(t('refreshFailed'), 'bad')
        } finally {
          refreshingRef.current = false
          setRefreshing(false)
        }
      }

      const restartZhanfu = async () => {
        setConfirmZhanfu(false)
        setZhanfuError('')
        setZhanfuDismissed('')
        try {
          const response = await fetch(`${BASE}/api/zhanfu/restart`, { method: 'POST', headers: { accept: 'application/json' } })
          const data = await response.json().catch(() => ({}))
          if (!response.ok) {
            setZhanfuError(response.status === 409 && !/站斧를 다시 켜는/.test(data.error || '')
              ? t('zhanfuBusy')
              : [data.error, data.hint].filter(Boolean).join(' — ') || `HTTP ${response.status}`)
            return
          }
          setZhanfu((previous) => ({ ...(previous || {}), restart: data.restart }))
        } catch (error) {
          setZhanfuError(String(error && error.message ? error.message : error))
        }
        void fetchZhanfu()
      }

      const refreshStoreCatalog = async () => {
        if (storeSyncing) return
        setStoreSyncing(true)
        setStoreSyncError('')
        try {
          const response = await fetch(`${BASE}/api/stores/refresh`, { method: 'POST', headers: { accept: 'application/json' } })
          const data = await response.json().catch(() => ({}))
          if (!response.ok || !data.sync?.ok) throw new Error(data.sync?.error || data.error || `HTTP ${response.status}`)
          setHealth((previous) => (previous ? { ...previous, stores: data.total, storeSync: data.sync } : previous))
          showNotice(t('storeSyncOk', { count: data.total }))
        } catch (error) {
          setStoreSyncError(String(error && error.message ? error.message : error))
        } finally {
          setStoreSyncing(false)
        }
      }

      const checkForUpdates = async () => {
        if (updateBusy) return
        setUpdateBusy('check')
        setUpdateError('')
        try {
          const response = await fetch(`${BASE}/api/update/check`, { method: 'POST', headers: { accept: 'application/json' } })
          const data = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error([data.error, data.hint].filter(Boolean).join(' — ') || `HTTP ${response.status}`)
          setUpdateInfo(data.update)
          if (data.update?.lastError) setUpdateError(data.update.lastError)
          else if (data.update?.available) showNotice(t('updateAvailable', { version: data.update.latestVersion }))
          else showNotice(t('updateUpToDate'))
        } catch (error) {
          setUpdateError(String(error && error.message ? error.message : error))
        } finally {
          setUpdateBusy('')
        }
      }

      const applyUpdateNow = async () => {
        if (updateBusy) return
        setUpdateBusy('apply')
        setUpdateError('')
        try {
          const response = await fetch(`${BASE}/api/update/apply`, { method: 'POST', headers: { accept: 'application/json' } })
          const data = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error([data.error, data.hint].filter(Boolean).join(' — ') || `HTTP ${response.status}`)
          setUpdateInfo(data.update)
          if (data.update?.lastError) setUpdateError(data.update.lastError)
          else showNotice(t('updateReloading'))
          void fetchHealth()
        } catch (error) {
          setUpdateError(String(error && error.message ? error.message : error))
        } finally {
          setUpdateBusy('')
        }
      }

      const persistRequests = async (rows) => {
        setSavingFlag('requests')
        try {
          const response = await fetch(`${BASE}/api/requests`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ rows }),
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const data = await response.json()
          markRequestsDirty(false)
          setRequests(normalizeRows(data.rows))
          setPageError('')
          showNotice(t('saved'))
          return data.rows
        } catch (error) {
          setPageError(String(error.message || error))
          return null
        } finally {
          setSavingFlag('')
        }
      }

      const updateRow = (id, patch) => {
        markRequestsDirty(true)
        setRequests((previous) => previous.map((row) => (row.id === id ? { ...row, ...patch } : row)))
      }

      const addRow = () => {
        markRequestsDirty(true)
        setRequests((previous) => [...previous, {
          id: `req-${Date.now()}-${previous.length}-${Math.random().toString(16).slice(2, 6)}`,
          store: previous.length ? previous[previous.length - 1].store : (store ? store.name : ''),
          keyword: '', product: '', item: '', quantity: 1, status: 'idle', message: '', last_run_id: '',
        }])
      }

      const removeRow = (id) => {
        markRequestsDirty(true)
        setRequests((previous) => previous.filter((row) => row.id !== id))
      }

      const copyRow = (row) => {
        markRequestsDirty(true)
        setRequests((previous) => {
          const index = previous.findIndex((entry) => entry.id === row.id)
          if (index < 0) return previous
          const copy = {
            ...row,
            id: `req-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
            status: 'idle',
            message: '',
            last_run_id: '',
          }
          const next = previous.slice()
          next.splice(index + 1, 0, copy)
          return next
        })
      }

      const openViewer = (viewRunId, names, index = 0) => {
        if (!names || !names.length) return
        setViewer({ runId: viewRunId, names, index: Math.max(0, Math.min(names.length - 1, index)) })
      }

      const closeUpload = () => {
        setUploadOpen(false)
        setUploadFile(null)
        setUploadError('')
        setDragOver(false)
      }

      const importFile = async (file) => {
        if (!file) return false
        setSavingFlag('upload')
        setUploading(true)
        setUploadError('')
        try {
          const bytes = new Uint8Array(await file.arrayBuffer())
          let binary = ''
          for (let offset = 0; offset < bytes.length; offset += 0x8000) {
            binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + 0x8000))
          }
          const response = await fetch(`${BASE}/api/requests/import`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ filename: file.name, data: btoa(binary) }),
          })
          const payload = await response.json().catch(() => ({}))
          if (!response.ok) {
            throw new Error(payload.hint ? `${payload.error} — ${payload.hint}` : (payload.error || `HTTP ${response.status}`))
          }
          const merged = [...requests, ...normalizeRows(payload.rows)]
          setRequests(merged)
          await persistRequests(merged)
          showNotice(t('rowsImported', { count: payload.rows.length }))
          closeUpload()
          return true
        } catch (error) {
          setUploadError(String(error.message || error))
          return false
        } finally {
          setSavingFlag('')
          setUploading(false)
        }
      }

      const saveSettings = async () => {
        if (!settings) return
        setSavingFlag('settings')
        try {
          const response = await fetch(`${BASE}/api/settings`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ settings }),
          })
          if (!response.ok) {
            const failure = await response.json().catch(() => ({}))
            throw new Error([failure.error, failure.hint].filter(Boolean).join(' — ') || `HTTP ${response.status}`)
          }
          const data = await response.json()
          savedSettingsRef.current = data.settings
          setSavedSettings(data.settings)
          setSettings(data.settings)
          setSettingsError('')
          showNotice(t('saved'))
          void fetchZhanfu()
        } catch (error) {
          setSettingsError(String(error.message || error))
        } finally {
          setSavingFlag('')
        }
      }

      const savePlan = async (nextPlan) => {
        setSavingFlag('plan')
        try {
          const response = await fetch(`${BASE}/api/plan`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(nextPlan),
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const data = await response.json()
          setPlan(data.plan)
          setNextRun(data.next_run)
          setPageError('')
          showNotice(t('saved'))
        } catch (error) {
          setPageError(String(error.message || error))
        } finally {
          setSavingFlag('')
        }
      }

      // 플랜은 바꾸는 즉시 저장한다(시각은 HH:MM이 완성됐을 때만).
      const updatePlan = (patch) => {
        const next = { ...plan, ...patch }
        setPlan(next)
        if (/^\d{2}:\d{2}$/.test(next.time || '')) void savePlan(next)
      }

      const deleteAllRequests = async () => {
        setConfirmDelete(null)
        setSavingFlag('requests')
        try {
          const response = await fetch(`${BASE}/api/requests`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ rows: [] }),
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          markRequestsDirty(false)
          setRequests([])
          showNotice(t('deleted'))
        } catch (error) {
          setPageError(String(error.message || error))
        } finally {
          setSavingFlag('')
        }
      }

      const deleteAllResults = async () => {
        setConfirmDelete(null)
        setSavingFlag('results')
        try {
          const response = await fetch(`${BASE}/api/results`, { method: 'DELETE' })
          const payload = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(payload.hint ? `${payload.error} — ${payload.hint}` : (payload.error || `HTTP ${response.status}`))
          setResults([])
          setHistory([])
          setBatch(null)
          showNotice(t('deleted'))
        } catch (error) {
          setPageError(String(error.message || error))
        } finally {
          setSavingFlag('')
        }
      }

      const runBatchNow = async () => {
        const runnable = requests.filter((row) => row.status !== 'succeeded')
        if (!runnable.length) {
          setPageError(t('noRunnable'))
          return
        }
        const saved = await persistRequests(requests)
        if (!saved) return
        setSavingFlag('batch')
        try {
          const response = await fetch(`${BASE}/api/batch/run`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({}),
          })
          const data = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(data.hint ? `${data.error} — ${data.hint}` : (data.error || `HTTP ${response.status}`))
          setBatch(data.batch)
          showNotice(t('runBatchStarted'))
        } catch (error) {
          setPageError(String(error.message || error))
        } finally {
          setSavingFlag('')
        }
      }

      const applyRunSnapshot = useCallback((snapshot) => {
        setStatus(snapshot.status || 'running')
        if (typeof snapshot.step === 'number') setStep(snapshot.step)
        if (snapshot.logs) setLogs(normalizeLogs(snapshot.logs))
        setArtifacts(snapshot.artifacts || [])
        if (snapshot.result) setResult(snapshot.result)
        if (snapshot.error) setRunError(snapshot.error)
        if (typeof snapshot.elapsed === 'number') setElapsed(snapshot.elapsed)
      }, [])

      const startPolling = useCallback((id) => {
        if (pollRef.current) return
        pollRef.current = setInterval(async () => {
          try {
            const response = await fetch(`${BASE}/api/runs/${id}`, { headers: { accept: 'application/json' } })
            if (!response.ok) return
            const snapshot = await response.json()
            applyRunSnapshot(snapshot)
            if (['succeeded', 'failed', 'cancelled'].includes(snapshot.status)) {
              closeStream()
              stopTimer()
              fetchHistory()
            }
          } catch { /* ignore */ }
        }, 2000)
      }, [applyRunSnapshot, closeStream, fetchHistory, stopTimer])

      const attachStream = useCallback((id) => {
        closeStream()
        const source = new EventSource(`${BASE}/api/runs/${id}/stream`)
        streamRef.current = source
        source.onmessage = (event) => {
          let message
          try { message = JSON.parse(event.data) } catch { return }
          if (message.type === 'log') {
            setLogs((previous) => {
              if (previous.some((entry) => entry.seq === message.seq)) return previous
              return [...previous, message]
            })
          } else if (message.type === 'artifact') {
            setArtifacts((previous) => (previous.includes(message.name) ? previous : [...previous, message.name]))
          } else if (message.type === 'status') {
            setStatus(message.status || 'running')
            if (typeof message.step === 'number') setStep(message.step)
            if (typeof message.elapsed === 'number') setElapsed(message.elapsed)
          } else if (message.type === 'done') {
            setStatus(message.status || 'succeeded')
            setResult(message.result || null)
            setRunError(message.error || null)
            if (typeof message.elapsed === 'number') setElapsed(message.elapsed)
            if (message.status === 'succeeded') setStep(STEP_KEYS.length - 1)
            closeStream()
            stopTimer()
            fetchHistory()
          }
        }
        source.onerror = () => {
          if (source.readyState === EventSource.CLOSED) {
            startPolling(id)
          }
        }
      }, [closeStream, fetchHistory, startPolling, stopTimer])

      const validate = (input) => {
        if (!input.store) return t('requiredStore')
        if (!String(input.keyword || '').trim()) return t('requiredKeyword')
        if (!/^\d{4,20}$/.test(String(input.product || '').trim())) return t('requiredProduct')
        if (!/^\d{4,20}$/.test(String(input.item || '').trim())) return t('requiredItem')
        const amount = Number(input.quantity)
        if (!Number.isInteger(amount) || amount < 1 || amount > 99) return t('requiredQuantity')
        return ''
      }

      const startRun = async (override) => {
        const input = override || { store, keyword, product, item, quantity }
        const problem = validate(input)
        if (problem) { setFormError(problem); return }
        setFormError('')
        setStarting(true)
        closeStream()
        setLogs([])
        setArtifacts([])
        setResult(null)
        setRunError(null)
        setStep(-1)
        setElapsed(0)
        setActiveHistory(null)
        setStatus('queued')
        logStick.current = true
        const params = {
          keyword: String(input.keyword).trim(),
          product: String(input.product).trim(),
          item: String(input.item).trim(),
          mall_id: input.store.id,
          mall_name: input.store.name,
          quantity: Number(input.quantity) || 1,
        }
        setRunParams(params)
        stopTimer()
        startedRef.current = Date.now()
        timerRef.current = setInterval(() => {
          const at = startedRef.current
          if (at) setElapsed(Math.round((Date.now() - at) / 1000))
        }, 1000)
        try {
          const response = await fetch(`${BASE}/api/runs`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              ...params,
              locale: (document.documentElement.lang || 'zh').slice(0, 2),
            }),
          })
          const data = await response.json().catch(() => ({}))
          if (!response.ok) {
            throw new Error(data.hint ? `${data.error} — ${data.hint}` : (data.error || `HTTP ${response.status}`))
          }
          setRunId(data.id)
          setStatus('running')
          attachStream(data.id)
          fetchHistory()
        } catch (error) {
          setStatus('failed')
          setRunError({ message: String(error && error.message ? error.message : error), hint: '' })
          stopTimer()
        } finally {
          setStarting(false)
        }
      }

      // 이전 실행 값으로 폼을 채우고 바로 다시 실행한다.
      const runAgain = (params) => {
        if (!params) return
        const nextStore = { id: String(params.mall_id || params.mall_name || ''), name: String(params.mall_name || params.mall_id || '') }
        const input = {
          store: nextStore.id ? nextStore : null,
          keyword: String(params.keyword || ''),
          product: String(params.product || ''),
          item: String(params.item || ''),
          quantity: String(params.quantity || 1),
        }
        setStore(input.store)
        setStoreQuery('')
        setKeyword(input.keyword)
        setProduct(input.product)
        setItem(input.item)
        setQuantity(input.quantity)
        setTab('single')
        void startRun(input)
      }

      const cancelRun = async () => {
        if (!runId) return
        setStatus('cancelling')
        try {
          await fetch(`${BASE}/api/runs/${runId}/cancel`, { method: 'POST' })
        } catch { /* ignore */ }
      }

      const openHistory = async (entry) => {
        closeStream()
        stopTimer()
        setActiveHistory(entry.id)
        setRunId(entry.id)
        setRunParams(entry.params || null)
        setLogs([])
        setArtifacts([])
        setResult(null)
        setRunError(null)
        setStep(typeof entry.step === 'number' ? entry.step : -1)
        setStatus(entry.status || 'idle')
        setElapsed(entry.elapsed || 0)
        logStick.current = true
        try {
          const response = await fetch(`${BASE}/api/runs/${entry.id}`)
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const snapshot = await response.json()
          setRunId(snapshot.id)
          if (snapshot.params) setRunParams(snapshot.params)
          setStatus(snapshot.status || 'idle')
          if (typeof snapshot.step === 'number') setStep(snapshot.step)
          setLogs(normalizeLogs(snapshot.logs))
          setArtifacts(snapshot.artifacts || [])
          setResult(snapshot.result || null)
          setRunError(snapshot.error || null)
          if (snapshot.result && snapshot.result.elapsed_sec) setElapsed(snapshot.result.elapsed_sec)
          else if (typeof snapshot.elapsed === 'number') setElapsed(snapshot.elapsed)
          if (snapshot.status === 'running') {
            startedRef.current = snapshot.startedAt || Date.now()
            attachStream(snapshot.id)
          }
        } catch (error) {
          setRunError({ message: String(error), hint: '' })
        }
      }

      const openResultDetail = (entry) => {
        setTab('single')
        void openHistory(entry)
      }

      const chooseStore = (entry) => {
        setStore({ id: String(entry.id), name: entry.name || String(entry.id) })
        setStoreQuery('')
        setStoreOpen(false)
        setFormError('')
      }

      const clearStore = () => {
        setStore(null)
        setStoreQuery('')
        setStoreOpen(true)
        setTimeout(() => { if (storeInputRef.current) storeInputRef.current.focus() }, 0)
      }

      const updateSettings = (patch) => setSettings((previous) => ({ ...previous, ...patch }))

      // ── effects ──

      useEffect(() => {
        // 전체 화면 새로고침에서 넘긴 탭 표시는 첫 마운트에서 한 번만 쓴다.
        try { window.sessionStorage.removeItem(RELOAD_TAB_KEY) } catch { /* ignore */ }
        fetchHealth()
        fetchHistory()
        void loadConfig()
        void loadResults()
        void loadBatch()
        fetch(`${BASE}/api/stores?q=${encodeURIComponent(STORE_DEFAULT)}&limit=10`)
          .then((response) => (response.ok ? response.json() : { items: [] }))
          .then((data) => {
            if (didDefaultStore.current) return
            didDefaultStore.current = true
            const items = data.items || []
            const match = items.find((entry) => entry.name === STORE_DEFAULT) || items[0]
            if (match) setStore((current) => current || { id: match.id, name: match.name })
          })
          .catch(() => { /* ignore */ })
        const healthTimer = setInterval(fetchHealth, 30000)
        return () => {
          clearInterval(healthTimer)
          closeStream()
          stopTimer()
          if (noticeTimer.current) clearTimeout(noticeTimer.current)
        }
      }, [closeStream, fetchHealth, fetchHistory, loadBatch, loadConfig, loadResults, stopTimer])

      useEffect(() => {
        if (tab === 'results') { void loadResults(); void loadBatch() }
        if (tab === 'requests' || tab === 'settings') void loadConfig()
        if (tab === 'requests') void loadBatch()
        setPageError('')
      }, [tab, loadBatch, loadConfig, loadResults])

      useEffect(() => {
        if (!batch || batch.status !== 'running') return undefined
        const timer = setInterval(async () => {
          try {
            const batchResponse = await fetch(`${BASE}/api/batch`)
            if (batchResponse.ok) {
              const data = await batchResponse.json()
              if (data.batch) setBatch(data.batch)
              if (data.batch && data.batch.status !== 'running') {
                void loadConfig()
                void loadResults()
                fetchHistory()
              }
            }
            const rowsResponse = await fetch(`${BASE}/api/requests`)
            if (rowsResponse.ok && !requestsDirtyRef.current) setRequests(normalizeRows((await rowsResponse.json()).rows))
            void loadResults()
          } catch { /* ignore */ }
        }, 3000)
        return () => clearInterval(timer)
      }, [batch?.status, fetchHistory, loadConfig, loadResults])

      // 열린 대화상자는 Esc로 닫고, 캡처 보기는 ←/→로 넘긴다.
      useEffect(() => {
        if (!viewer && !orderResult && !uploadOpen && !confirmZhanfu && !confirmDelete && !confirmReload) return undefined
        const onKey = (event) => {
          if (event.key === 'Escape') {
            setViewer(null)
            setOrderResult(null)
            if (uploadOpen) closeUpload()
            setConfirmZhanfu(false)
            setConfirmDelete(null)
            setConfirmReload(false)
          }
          if (viewer && event.key === 'ArrowLeft') {
            setViewer((current) => (current ? { ...current, index: (current.index - 1 + current.names.length) % current.names.length } : current))
          }
          if (viewer && event.key === 'ArrowRight') {
            setViewer((current) => (current ? { ...current, index: (current.index + 1) % current.names.length } : current))
          }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [viewer, orderResult, uploadOpen, confirmZhanfu, confirmDelete, confirmReload])

      const zhanfuRestartRunning = Boolean(zhanfu && zhanfu.restart && zhanfu.restart.status === 'running')
      useEffect(() => {
        void fetchZhanfu()
        const delay = zhanfuRestartRunning ? 1000 : (tab === 'settings' ? 5000 : 15000)
        const timer = setInterval(() => { void fetchZhanfu() }, delay)
        return () => clearInterval(timer)
      }, [fetchZhanfu, tab, zhanfuRestartRunning])

      const zhanfuRestartId = zhanfu && zhanfu.restart ? `${zhanfu.restart.id}:${zhanfu.restart.status}` : ''
      useEffect(() => {
        if (zhanfuRestartId && !zhanfuRestartRunning) void fetchHealth()
      }, [zhanfuRestartId, zhanfuRestartRunning, fetchHealth])

      useEffect(() => {
        if (!storeOpen) return undefined
        let cancelled = false
        setStoreLoading(true)
        const timer = setTimeout(async () => {
          try {
            const response = await fetch(`${BASE}/api/stores?q=${encodeURIComponent(storeQuery)}&limit=30`)
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const data = await response.json()
            if (!cancelled) { setStoreResults(data.items || []); setStoreActive(0) }
          } catch {
            if (!cancelled) setStoreResults([])
          } finally {
            if (!cancelled) setStoreLoading(false)
          }
        }, 220)
        return () => { cancelled = true; clearTimeout(timer) }
      }, [storeQuery, storeOpen])

      // 로그는 사용자가 위로 스크롤해 읽는 중이 아니면 맨 아래를 따라간다.
      useEffect(() => {
        if (logRef.current && logStick.current) logRef.current.scrollTop = logRef.current.scrollHeight
      }, [logs])

      // ── derived state ──

      const busy = ['queued', 'running', 'cancelling'].includes(status) && Boolean(runId)
      const screenshots = result && Array.isArray(result.screenshots) && result.screenshots.length
        ? result.screenshots
        : artifacts
      const zhanfuPort = (zhanfu && zhanfu.port) || (settings && settings.api_port) || 12678
      const zhanfuBlocked = busy || Boolean(zhanfu && (zhanfu.active > 0 || zhanfu.batchRunning))
      const batchRunning = Boolean(batch && batch.status === 'running')
      const runnableCount = requests.filter((row) => row.status !== 'succeeded').length
      const settingsDirty = Boolean(settings && savedSettings && JSON.stringify(settings) !== JSON.stringify(savedSettings))

      const reloadWholePage = () => {
        setConfirmReload(false)
        setReloading(true)
        try {
          window.sessionStorage.setItem(RELOAD_RESUME_KEY, '1')
          window.sessionStorage.setItem(RELOAD_TAB_KEY, tab)
        } catch { /* 저장소를 못 써도 화면 새로고침은 진행한다 */ }
        window.location.reload()
      }
      const requestReload = () => {
        if (requestsDirty || settingsDirty) { setConfirmReload(true); return }
        reloadWholePage()
      }

      // 站斧 연결 상태를 하나로 정리한다: checking | connected | down | restarting
      const conn = (() => {
        if (zhanfuRestartRunning) return 'restarting'
        if (zhanfu) return zhanfu.webdriver ? 'connected' : 'down'
        if (health && health.zhanfu) return health.zhanfu.ok ? 'connected' : 'down'
        return 'checking'
      })()

      // ── render helpers ──

      const zhanfuButton = (size) => h('button', {
        type: 'button',
        className: `cpa-btn secondary${size ? ` ${size}` : ''}`,
        disabled: zhanfuRestartRunning || zhanfuBlocked,
        title: zhanfuBlocked ? t('zhanfuBusy') : t('zhanfuConfirm'),
        onClick: (event) => { event.stopPropagation(); setZhanfuError(''); setConfirmZhanfu(true) },
      }, zhanfuRestartRunning ? h(Spinner) : h(Icon, { name: 'refresh', size: 14 }),
      zhanfuRestartRunning ? t('zhanfuRestarting') : t('zhanfuRestart'))

      const connLabel = () => ({
        checking: t('connChecking'),
        connected: t('connConnected'),
        down: t('connDown'),
        restarting: t('connRestarting'),
      })[conn]

      const connTone = () => ({ checking: '', connected: 'ok', down: 'bad', restarting: 'warn' })[conn]

      const renderConnPill = () => h('button', {
        type: 'button', className: 'cpa-conn',
        title: zhanfu && zhanfu.exe ? zhanfu.exe : '',
        onClick: () => setTab('settings'),
      },
      conn === 'restarting' ? h(Spinner) : h('span', { className: `cpa-dot ${connTone()}` }),
      h('b', null, connLabel()),
      conn === 'connected' ? h('span', null, `127.0.0.1:${zhanfuPort}`) : null)

      // 상단에는 가장 중요한 알림 하나만 보여 준다(중복 배너 없음).
      const callout = (() => {
        const restart = zhanfu && zhanfu.restart
        const port = (restart && restart.port) || zhanfuPort
        if (zhanfuError) {
          return { key: 'error', tone: 'bad', title: t('zf.err.default'), text: zhanfuError, dismiss: () => setZhanfuError('') }
        }
        if (restart && restart.status === 'running') {
          return {
            key: restart.id, tone: 'info', spinner: true, title: t('connRestarting'),
            text: ZF_PHASES.includes(restart.phase) ? t(`zf.phase.${restart.phase}`, { port }) : (restart.message || ''),
          }
        }
        if (restart && zhanfuDismissed !== restart.id && Date.now() - (restart.finishedAt || 0) <= 10 * 60 * 1000) {
          if (restart.status === 'succeeded') {
            return { key: restart.id, tone: 'ok', title: t('connConnected'), text: t('zf.done', { port }), dismiss: () => setZhanfuDismissed(restart.id) }
          }
          if (restart.status === 'failed' || restart.status === 'error') {
            return {
              key: restart.id, tone: 'bad', title: t('zf.err.default'),
              text: ZF_ERROR_CODES.includes(restart.code)
                ? t(`zf.err.${restart.code}`, { port, code: String(restart.exitCode ?? '?') })
                : (restart.message || ''),
              detail: [restart.message, restart.hint].filter(Boolean).join(' — '),
              action: zhanfuBlocked ? null : zhanfuButton('sm'),
              dismiss: () => setZhanfuDismissed(restart.id),
            }
          }
        }
        if (healthError) return { key: 'host', tone: 'bad', title: t('failTitle'), text: t('hostDown', { reason: healthError }) }
        if (health && health.engine && !health.engine.ok) {
          return { key: 'engine', tone: 'bad', title: t('healthEngine'), text: t('engineDown', { hint: health.engine.hint || '' }) }
        }
        if (conn === 'down') {
          const running = zhanfu ? zhanfu.running : true
          return {
            key: 'down', tone: 'warn', title: t('connDownTitle'),
            text: `${running ? t('connDownRunning', { port: zhanfuPort }) : t('connDownStopped')} ${zhanfuBlocked ? t('zhanfuBusy') : t('connDownAction')}`,
            detail: health && health.zhanfu && health.zhanfu.error ? health.zhanfu.error : '',
            action: zhanfuButton('sm'),
          }
        }
        if (zhanfuFetchError) {
          return {
            key: 'fetch', tone: 'bad', title: t('zhanfuStatusFailed'), text: t('zhanfuFetchError', { reason: zhanfuFetchError }),
            dismiss: () => { setZhanfuFetchError(''); zhanfuFailures.current = 0 },
          }
        }
        return null
      })()

      const renderCallout = () => {
        if (!callout) return null
        const icon = { ok: 'checkCircle', bad: 'alertCircle', warn: 'alert', info: 'info' }[callout.tone] || 'info'
        return h('div', { className: `cpa-callout ${callout.tone}`, role: callout.tone === 'bad' ? 'alert' : 'status', title: callout.detail || undefined },
          h('span', { className: 'cpa-callout-icon' }, callout.spinner ? h(Spinner) : h(Icon, { name: icon, size: 18 })),
          h('div', { className: 'cpa-callout-body' },
            h('div', { className: 'cpa-callout-title' }, callout.title),
            callout.text ? h('div', { className: 'cpa-callout-text' }, callout.text) : null),
          (callout.action || callout.dismiss)
            ? h('div', { className: 'cpa-callout-actions' },
              callout.action || null,
              callout.dismiss
                ? h('button', { type: 'button', className: 'cpa-icon-btn', title: t('dismiss'), 'aria-label': t('dismiss'), onClick: callout.dismiss }, h(Icon, { name: 'x', size: 14 }))
                : null)
            : null)
      }

      const renderTabs = () => h('div', { className: 'cpa-tabs', role: 'tablist' }, [
        ['single', t('tab.single'), busy ? 'spin' : null],
        ['requests', t('tab.requests'), batchRunning ? 'spin' : (requests.length || null)],
        ['results', t('tab.results'), results.length || null],
        ['settings', t('tab.settings'), settingsDirty ? '•' : null],
      ].map(([key, label, badge]) => h('button', {
        key, type: 'button', role: 'tab', 'aria-selected': tab === key,
        className: `cpa-tab ${tab === key ? 'active' : ''}`,
        onClick: () => setTab(key),
      }, label,
      badge === 'spin' ? h(Spinner) : (badge != null ? h('span', { className: 'cpa-tab-count' }, String(badge)) : null))))

      // ── single test ──

      const renderStoreField = () => {
        const numeric = /^\d{3,20}$/.test(storeQuery.trim())
        const options = []
        if (numeric) options.push({ custom: true, id: storeQuery.trim(), name: storeQuery.trim() })
        for (const entry of storeResults) options.push(entry)
        const menu = storeOpen
          ? h('div', { className: 'cpa-store-menu', role: 'listbox' },
            options.length
              ? options.map((entry, index) => h('div', {
                key: entry.custom ? 'custom' : entry.id, role: 'option', 'aria-selected': index === storeActive,
                className: `cpa-store-row${index === storeActive ? ' active' : ''}`,
                onMouseDown: (event) => event.preventDefault(),
                onClick: () => chooseStore(entry),
              },
              entry.custom
                ? h('span', { className: 'cpa-store-name' }, t('storeUseId', { id: entry.id }))
                : [h('span', { key: 'n', className: 'cpa-store-name' }, entry.name || entry.id),
                  h('span', { key: 'm', className: 'cpa-store-meta' }, `${entry.id}${entry.ipBound ? ' · IP' : ''}`)]))
              : h('div', { className: 'cpa-store-empty' }, storeLoading ? t('storeSearching') : t('storeEmpty')))
          : null
        return h('div', { className: 'cpa-field' },
          h('label', { className: 'cpa-label', htmlFor: 'cpa-store' }, t('store'), h('span', { className: 'cpa-req' }, '*')),
          store && !storeOpen
            ? h('div', {
              className: 'cpa-store-selected', role: 'button', tabIndex: 0, title: t('storeChange'),
              onClick: clearStore,
              onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); clearStore() } },
            },
            h('b', null, store.name), h('span', { className: 'cpa-muted' }, store.id),
            h('span', { className: 'cpa-icon-btn', 'aria-hidden': true }, h(Icon, { name: 'chevronDown', size: 14 })))
            : h('div', { className: 'cpa-store' },
              h('input', {
                id: 'cpa-store', ref: storeInputRef, className: 'cpa-input', value: storeQuery,
                placeholder: t('storePlaceholder'), autoComplete: 'off', spellCheck: false,
                role: 'combobox', 'aria-expanded': storeOpen,
                onChange: (event) => { setStoreQuery(event.target.value); setStore(null); setStoreOpen(true) },
                onFocus: () => setStoreOpen(true),
                onBlur: () => setTimeout(() => setStoreOpen(false), 160),
                onKeyDown: (event) => {
                  if (event.key === 'ArrowDown') { event.preventDefault(); setStoreActive((i) => Math.min(options.length - 1, i + 1)) }
                  if (event.key === 'ArrowUp') { event.preventDefault(); setStoreActive((i) => Math.max(0, i - 1)) }
                  if (event.key === 'Enter' && options.length) {
                    event.preventDefault()
                    chooseStore(options[Math.min(storeActive, options.length - 1)])
                  }
                },
              }),
              menu))
      }

      const submitOnEnter = (event) => {
        if (event.key === 'Enter' && !busy && !starting) { event.preventDefault(); void startRun() }
      }

      const renderForm = () => {
        const qty = Math.max(1, Math.min(99, Number(quantity) || 1))
        const tag = (label, on) => h('span', { className: `cpa-tag${on ? '' : ' off'}` }, label)
        return h('section', { className: 'cpa-card' },
          h('div', { className: 'cpa-card-head' }, h('h2', null, t('formTitle'))),
          formError ? h('div', { className: 'cpa-error', role: 'alert' }, h(Icon, { name: 'alertCircle', size: 16 }), formError) : null,
          renderStoreField(),
          h('div', { className: 'cpa-field' },
            h('label', { className: 'cpa-label', htmlFor: 'cpa-keyword' }, t('keyword'), h('span', { className: 'cpa-req' }, '*')),
            h('input', {
              id: 'cpa-keyword', className: 'cpa-input', value: keyword, placeholder: t('keywordPlaceholder'),
              onChange: (event) => setKeyword(event.target.value), onKeyDown: submitOnEnter, spellCheck: false,
            })),
          h('div', { className: 'cpa-row2' },
            h('div', { className: 'cpa-field' },
              h('label', { className: 'cpa-label', htmlFor: 'cpa-product' }, t('product'), h('span', { className: 'cpa-req' }, '*')),
              h('input', {
                id: 'cpa-product', className: 'cpa-input mono', value: product, placeholder: t('productPlaceholder'), inputMode: 'numeric',
                onChange: (event) => setProduct(event.target.value.replace(/[^\d]/g, '')), onKeyDown: submitOnEnter, spellCheck: false,
              })),
            h('div', { className: 'cpa-field' },
              h('label', { className: 'cpa-label', htmlFor: 'cpa-item' }, t('item'), h('span', { className: 'cpa-req' }, '*')),
              h('input', {
                id: 'cpa-item', className: 'cpa-input mono', value: item, placeholder: t('itemPlaceholder'), inputMode: 'numeric',
                onChange: (event) => setItem(event.target.value.replace(/[^\d]/g, '')), onKeyDown: submitOnEnter, spellCheck: false,
              }))),
          h('div', { className: 'cpa-field' },
            h('label', { className: 'cpa-label', htmlFor: 'cpa-qty' }, t('quantity')),
            h('div', { className: 'cpa-stepper' },
              h('button', { type: 'button', className: 'cpa-icon-btn', 'aria-label': t('quantityDec'), disabled: qty <= 1, onClick: () => setQuantity(String(Math.max(1, qty - 1))) }, h(Icon, { name: 'minus', size: 14 })),
              h('input', {
                id: 'cpa-qty', inputMode: 'numeric', 'aria-label': t('quantity'), value: quantity,
                onChange: (event) => setQuantity(event.target.value.replace(/[^\d]/g, '').slice(0, 2)), onKeyDown: submitOnEnter,
              }),
              h('button', { type: 'button', className: 'cpa-icon-btn', 'aria-label': t('quantityInc'), disabled: qty >= 99, onClick: () => setQuantity(String(Math.min(99, qty + 1))) }, h(Icon, { name: 'plus', size: 14 })))),
          h('div', { className: 'cpa-summary-box' },
            h('div', { className: 'cpa-summary-head' },
              h('span', null, t('optionsSummary')),
              h('button', { type: 'button', className: 'cpa-link-btn', onClick: () => setTab('settings') }, t('editOptions'))),
            settings
              ? h('div', { className: 'cpa-summary-tags' },
                tag(t('browse'), settings.browse),
                tag(t('pagesCount', { count: settings.pages }), true),
                tag(t('addToCart'), settings.add_to_cart),
                tag(t('step.7'), settings.go_checkout),
                tag(t('goOrder'), settings.go_order),
                settings.go_order && settings.fast_order !== false ? tag(t('fastOrderTag'), true) : null)
              : h('span', { className: 'cpa-muted' }, '…')),
          busy
            ? h('button', {
              type: 'button', className: 'cpa-btn md secondary block',
              disabled: status === 'cancelling',
              onClick: () => { void cancelRun() },
            }, status === 'cancelling' ? h(Spinner) : h(Icon, { name: 'stop', size: 14 }), status === 'cancelling' ? t('cancelling') : t('cancel'))
            : h('button', {
              type: 'button', className: 'cpa-btn md primary block',
              disabled: starting,
              onClick: () => { void startRun() },
            }, starting ? h(Spinner) : h(Icon, { name: 'play', size: 14 }), starting ? t('starting') : t('start')),
          settings && settings.go_order
            ? h('div', { className: 'cpa-safe cpa-order-note' }, h(Icon, { name: 'alertCircle', size: 14 }), t('noteOrder'))
            : h('div', { className: 'cpa-safe' }, h(Icon, { name: 'shield', size: 14 }), t('note')))
      }

      const renderHistory = () => h('section', { className: 'cpa-card' },
        h('div', { className: 'cpa-card-head' }, h('h2', null, t('history'))),
        history.length
          ? h('div', { className: 'cpa-history-list' }, history.slice(0, 8).map((entry) => {
            const params = entry.params || {}
            return h('button', {
              key: entry.id, type: 'button', 'data-cpa-history': '',
              className: `cpa-history-row ${activeHistory === entry.id ? 'active' : ''}`,
              onClick: () => { void openHistory(entry) },
            },
            h(StatusChip, { status: entry.status, t }),
            h('span', { className: 'cpa-history-main', title: `${params.keyword || ''} · ${params.product || ''} / ${params.item || ''}` },
              h('b', null, params.mall_name || params.mall_id || entry.id),
              params.keyword || ''),
            h('span', { className: 'cpa-history-sub' }, `${formatDateTime(entry.createdAt)}${entry.elapsed ? ` · ${formatElapsed(entry.elapsed)}` : ''}`))
          }))
          : h('div', { className: 'cpa-muted' }, t('historyEmpty')))

      const renderSteps = () => {
        const failed = status === 'failed' || status === 'cancelled'
        return h('div', { className: 'cpa-steps' }, STEP_KEYS.map((key, index) => {
          let state = ''
          if (status === 'succeeded') state = 'done'
          else if (index < step) state = 'done'
          else if (index === step && ['running', 'cancelling', 'queued'].includes(status)) state = 'active'
          else if (index === Math.max(0, step) && failed) state = 'fail'
          const mark = state === 'done' ? h(Icon, { name: 'check', size: 12, stroke: 2.4 })
            : state === 'fail' ? h(Icon, { name: 'x', size: 12, stroke: 2.4 })
              : String(index + 1)
          return h('div', { key, className: `cpa-step ${state}${index === 0 ? ' first' : ''}` },
            h('span', { className: 'cpa-step-num' }, mark),
            h('span', { className: 'cpa-step-label' }, t(key)))
        }))
      }

      const renderShots = (names) => h('div', { className: 'cpa-shots' }, names.map((name, index) => h('button', {
        key: name, type: 'button', className: 'cpa-shot', title: t('openImage'),
        onClick: () => openViewer(runId, names, index),
      },
      h('img', { src: shotUrl(runId, name), alt: t(SHOT_LABELS[name] || 'screenshots'), loading: 'lazy' }),
      h('span', null, t(SHOT_LABELS[name] || 'screenshots')))))

      const renderOutcome = () => {
        if (!result && !runError && status !== 'cancelled') return null
        const failed = Boolean(runError) || (result && result.ok === false)
        if (!failed && result) {
          const order = result.order && result.order.orderId ? result.order : null
          const orderStatus = order ? (order.status === 'waiting_deposit' ? t('orderWaiting') : order.status === 'paid' ? t('orderPaid') : t('orderUnknown')) : ''
          const detailUrl = order?.orderUrl || result.final_url || ''
          const orderMeta = order ? [
            order.bankName || '',
            order.depositor ? `${t('depositor')} ${order.depositor}` : '',
            order.depositAmount != null ? `${Number(order.depositAmount).toLocaleString('ko-KR')}원` : '',
            order.deadlineKst ? `${t('depositDeadline')} ${order.deadlineKst}` : '',
          ].filter(Boolean).join(' · ') : ''
          return h('div', { className: 'cpa-outcome' },
            h('div', { className: 'cpa-outcome-head' },
              h(Icon, { name: 'checkCircle', size: 20 }),
              h('div', null,
                h('div', { className: 'cpa-outcome-title' }, order ? t('orderPlaced') : result.checkout_reached ? t('checkoutReached') : t('succeeded')),
                h('div', { className: 'cpa-outcome-sub' },
                  [orderStatus, `${t('elapsed')} ${formatElapsed(result.elapsed_sec)}`, result.quantity ? `${t('quantity')} ${result.quantity}` : '']
                    .filter(Boolean).join(' · ')))),
            h('div', { className: 'cpa-outcome-body' },
              order ? h('div', { className: 'cpa-order-box' },
                h('div', { className: 'cpa-order-head' },
                  h('b', null, t('depositAccount')),
                  h('span', { className: `cpa-chip ${order.status === 'waiting_deposit' ? 'ok' : 'warn'}` }, orderStatus)),
                order.accountNumber ? h('div', { className: 'cpa-order-account' }, order.accountNumber) : null,
                orderMeta ? h('div', { className: 'cpa-order-meta' }, orderMeta) : null,
                h('div', null,
                  h('button', { type: 'button', className: 'cpa-btn sm secondary', onClick: () => setOrderResult({ order, params: runParams || {} }) },
                    h(Icon, { name: 'doc', size: 14 }), t('orderResult'))),
                order.status === 'unknown' ? h('div', { className: 'cpa-hint', style: { margin: 0 } }, t('orderUnknownHint')) : null) : null,
              !order && result.payment_button_present ? h('div', { className: 'cpa-safe', style: { margin: 0, justifyContent: 'flex-start' } }, h(Icon, { name: 'shield', size: 14 }), t('paymentNote')) : null,
              h('dl', { className: 'cpa-kv', style: { margin: 0 } },
                order ? [h('dt', { key: 'oi-t' }, t('orderId')), h('dd', { key: 'oi-v', className: 'mono' }, order.orderId)] : null,
                result.order_summary ? [h('dt', { key: 'st' }, t('orderSummary')), h('dd', { key: 'sd' }, result.order_summary)] : null,
                detailUrl ? [h('dt', { key: 'ut' }, order ? t('orderDetailLink') : t('finalUrl')), h('dd', { key: 'ud' }, h('a', { className: 'cpa-url', href: detailUrl, target: '_blank', rel: 'noreferrer' }, detailUrl))] : null),
              screenshots.length ? renderShots(screenshots) : null))
        }
        const error = runError || { message: t('failTitle'), hint: '' }
        const zfConn = isZhanfuConnError(error)
        const errorShot = screenshots.includes('99_error.png')
        const stepLabel = step >= 0 && step < STEP_KEYS.length ? t(STEP_KEYS[step]) : ''
        const cancelled = status === 'cancelled' && !runError
        return h('div', { className: `cpa-outcome ${cancelled ? 'warn' : 'bad'}` },
          h('div', { className: 'cpa-outcome-head' },
            h(Icon, { name: cancelled ? 'info' : 'alertCircle', size: 20 }),
            h('div', null,
              h('div', { className: 'cpa-outcome-title' }, cancelled ? t('cancelled') : (error.message || t('failTitle'))),
              stepLabel && !cancelled ? h('div', { className: 'cpa-outcome-sub' }, `${t('failedAtStep', { step: stepLabel })}${error.code ? ` · ${error.code}` : ''}`) : null)),
          h('div', { className: 'cpa-outcome-body' },
            error.hint ? h('div', { className: 'cpa-next' }, h('b', null, t('nextStep')), error.hint) : null,
            h('div', { className: 'cpa-outcome-actions' },
              zfConn ? zhanfuButton('sm') : null,
              errorShot ? h('button', { type: 'button', className: 'cpa-btn sm secondary', onClick: () => openViewer(runId, screenshots, screenshots.indexOf('99_error.png')) }, h(Icon, { name: 'image', size: 14 }), t('showFailureShot')) : null,
              runParams && !busy ? h('button', { type: 'button', className: 'cpa-btn sm secondary', onClick: () => runAgain(runParams) }, h(Icon, { name: 'refresh', size: 14 }), t('runAgain')) : null),
            screenshots.length ? renderShots(screenshots) : null))
      }

      const renderLog = () => h('div', null,
        h('div', { className: 'cpa-log-head' },
          h('h3', null, t('log')),
          runId && logs.length ? h('a', { className: 'cpa-link-btn', href: `${BASE}/api/runs/${runId}/log`, target: '_blank', rel: 'noreferrer' }, h(Icon, { name: 'download', size: 14 }), t('downloadLog')) : null),
        logs.length
          ? h('div', {
            className: 'cpa-log', ref: logRef, role: 'log',
            onScroll: (event) => {
              const el = event.currentTarget
              logStick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
            },
          }, logs.map((entry) => h('div', { key: entry.seq ?? `${entry.t}-${entry.msg}`, className: `cpa-log-line ${entry.level || 'info'}` },
            h('span', { className: 't' }, entry.t || ''),
            h('span', { className: 'm' }, entry.msg || ''))))
          : h('div', { className: 'cpa-log empty' }, t('logEmpty')))

      const renderRunCard = () => {
        const hasRun = Boolean(runId) || status !== 'idle'
        if (!hasRun) {
          return h('section', { className: 'cpa-card' },
            h('div', { className: 'cpa-card-head' }, h('h2', null, t('progress'))),
            renderSteps(),
            h(EmptyState, { icon: 'play', title: t('runEmptyTitle'), desc: t('runEmptyDesc') }))
        }
        const params = runParams || {}
        return h('section', { className: 'cpa-card' },
          h('div', { className: 'cpa-card-head' },
            h('h2', null, t('progress')),
            h('div', { className: 'cpa-run-meta' },
              elapsed ? h('span', null, formatElapsed(elapsed)) : null,
              h(StatusChip, { status, t }))),
          params.keyword || params.mall_name || params.mall_id
            ? h('div', { className: 'cpa-run-target' },
              h('b', null, params.mall_name || params.mall_id || ''),
              h('span', null, params.keyword || ''),
              h('span', { className: 'mono' }, `${params.product || ''} / ${params.item || ''}`),
              params.quantity ? h('span', null, `× ${params.quantity}`) : null)
            : null,
          renderSteps(),
          renderOutcome(),
          renderLog())
      }

      const renderSingleTab = () => h('div', { className: 'cpa-single' },
        h('div', { className: 'cpa-area-form' }, renderForm()),
        h('div', { className: 'cpa-area-run' }, renderRunCard()),
        h('div', { className: 'cpa-area-hist' }, renderHistory()))

      // ── requests ──

      const renderBatchStrip = () => {
        if (!batch) return null
        const total = Math.max(0, Number(batch.total) || 0)
        const done = Math.max(0, Number(batch.completed) || 0)
        const failedCount = Math.max(0, Number(batch.failed) || 0)
        const okWidth = total ? `${(Math.max(0, done - failedCount) / total) * 100}%` : '0%'
        const badWidth = total ? `${(failedCount / total) * 100}%` : '0%'
        return h('div', { className: 'cpa-strip', role: 'status' },
          batchRunning ? h(Spinner) : h(Icon, { name: 'checkCircle', size: 16 }),
          h('b', null, batchRunning ? t('batchRunning') : t('batchFinished')),
          h('span', null, t('batchProgress', { done, total })),
          failedCount ? h('span', { className: 'cpa-chip bad' }, t('batchFailed', { count: failedCount })) : null,
          h('div', { className: 'cpa-progress', 'aria-hidden': true }, h('i', { style: { width: okWidth } }), h('i', { className: 'bad', style: { width: badWidth } })),
          tab !== 'results' ? h('button', { type: 'button', className: 'cpa-link-btn', onClick: () => setTab('results') }, t('viewResults')) : null)
      }

      const renderPlanStrip = () => h('div', { className: 'cpa-strip' },
        h(Icon, { name: 'clock', size: 16 }),
        h(Switch, { checked: plan.enabled, label: t('plan'), disabled: savingFlag === 'plan', onChange: (checked) => updatePlan({ enabled: checked }) }, h('b', null, t('plan'))),
        h('input', {
          type: 'time', value: plan.time || '09:00', 'aria-label': t('planTime'),
          onChange: (event) => updatePlan({ time: event.target.value }),
        }),
        h('span', { className: 'cpa-grow' }, plan.enabled && nextRun ? t('nextRun', { time: formatDateTime(nextRun) }) : t('planOffHint')))

      const renderRequestsTab = () => {
        const toolbar = h('div', { className: 'cpa-toolbar' },
          h('div', { className: 'cpa-toolbar-title' },
            h('b', null, t('tab.requests')),
            h('span', null, t('requestsSummary', { total: requests.length, runnable: runnableCount }))),
          requestsDirty
            ? h('span', { className: 'cpa-dirty' }, h('span', { className: 'cpa-dot warn' }), t('unsaved'))
            : null,
          requestsDirty
            ? h('button', { type: 'button', className: 'cpa-btn secondary', disabled: savingFlag === 'requests', onClick: () => { void persistRequests(requests) } },
              savingFlag === 'requests' ? h(Spinner) : null, savingFlag === 'requests' ? t('saving') : t('save'))
            : null,
          // 행이 없으면 빈 화면의 버튼만 보여 준다(같은 버튼을 두 번 두지 않는다).
          requests.length ? [
            h('button', { key: 'add', type: 'button', className: 'cpa-btn secondary', onClick: addRow }, h(Icon, { name: 'plus', size: 14 }), t('addRow')),
            h('button', { key: 'up', type: 'button', className: 'cpa-btn secondary', onClick: () => { setUploadError(''); setUploadOpen(true) } }, h(Icon, { name: 'upload', size: 14 }), t('excelUpload')),
            h('button', { key: 'del', type: 'button', className: 'cpa-btn danger', disabled: savingFlag === 'requests', onClick: () => setConfirmDelete('requests') }, h(Icon, { name: 'trash', size: 14 }), t('deleteAll')),
            h('span', { key: 'sep', className: 'cpa-sep' }),
            h('button', {
              key: 'run', type: 'button', className: 'cpa-btn primary',
              disabled: savingFlag === 'batch' || batchRunning || runnableCount === 0,
              title: runnableCount === 0 ? t('noRunnable') : t('requestsRule'),
              onClick: () => { void runBatchNow() },
            }, savingFlag === 'batch' ? h(Spinner) : h(Icon, { name: 'play', size: 14 }), t('runNowCount', { count: runnableCount })),
          ] : null)
        const body = requests.length
          ? h('div', { className: 'cpa-table-wrap' },
            h('table', { className: 'cpa-table' },
              h('colgroup', null,
                h('col', { style: { width: '44px' } }),
                h('col', { style: { width: '120px' } }),
                h('col', null),
                h('col', { style: { width: '140px' } }),
                h('col', { style: { width: '150px' } }),
                h('col', { style: { width: '72px' } }),
                h('col', { style: { width: '112px' } }),
                h('col', { style: { width: '76px' } })),
              h('thead', null, h('tr', null,
                h('th', { className: 'center' }, '#'),
                h('th', null, t('col.store')),
                h('th', null, t('col.keyword')),
                h('th', null, t('col.product')),
                h('th', null, t('col.item')),
                h('th', { className: 'center' }, t('col.quantity')),
                h('th', null, t('col.status')),
                h('th', null, ''))),
              h('tbody', null, requests.map((row, index) => h('tr', { key: row.id },
                h('td', { className: 'idx' }, String(index + 1)),
                ['store', 'keyword', 'product', 'item'].map((field) => h('td', { key: field },
                  h('input', {
                    className: `cpa-cell${field === 'product' || field === 'item' ? ' mono' : ''}`,
                    value: row[field] ?? '', 'aria-label': `${t(`col.${field}`)} ${index + 1}`,
                    placeholder: field === 'store' ? (store ? store.name : STORE_DEFAULT) : '',
                    inputMode: field === 'product' || field === 'item' ? 'numeric' : undefined,
                    spellCheck: false,
                    onChange: (event) => updateRow(row.id, { [field]: event.target.value }),
                  }))),
                h('td', null,
                  h('input', {
                    className: 'cpa-cell qty', value: String(row.quantity ?? 1), inputMode: 'numeric', 'aria-label': `${t('col.quantity')} ${index + 1}`,
                    onChange: (event) => updateRow(row.id, { quantity: event.target.value.replace(/[^\d]/g, '').slice(0, 2) }),
                  })),
                h('td', null, h(StatusChip, { status: row.status, t, title: row.message || undefined })),
                h('td', null, h('div', { className: 'cpa-row-actions' },
                  h('button', { type: 'button', className: 'cpa-icon-btn', title: t('copyRow'), 'aria-label': t('copyRow'), onClick: () => copyRow(row) }, h(Icon, { name: 'copy', size: 15 })),
                  h('button', { type: 'button', className: 'cpa-icon-btn danger', title: t('deleteRow'), 'aria-label': t('deleteRow'), onClick: () => removeRow(row.id) }, h(Icon, { name: 'trash', size: 15 })))))))))
          : h(EmptyState, {
            icon: 'table', title: t('noRequests'), desc: t('noRequestsDesc'),
            actions: [
              h('button', { key: 'add', type: 'button', className: 'cpa-btn primary', onClick: addRow }, h(Icon, { name: 'plus', size: 14 }), t('addRow')),
              h('button', { key: 'up', type: 'button', className: 'cpa-btn secondary', onClick: () => { setUploadError(''); setUploadOpen(true) } }, h(Icon, { name: 'upload', size: 14 }), t('excelUpload')),
              h('a', { key: 'tpl', className: 'cpa-btn ghost', href: `${BASE}/api/requests/template.xlsx`, download: 'coupang-requests-template.xlsx' }, h(Icon, { name: 'download', size: 14 }), t('templateDownload')),
            ],
          })
        return h('section', { className: 'cpa-card' },
          toolbar,
          pageError ? h('div', { className: 'cpa-error', role: 'alert' }, h(Icon, { name: 'alertCircle', size: 16 }), pageError) : null,
          renderBatchStrip(),
          renderPlanStrip(),
          body,
          requests.length ? h('div', { className: 'cpa-hint' }, t('requestsRule')) : null)
      }

      // ── results ──

      const renderResultsTab = () => {
        const counts = {
          all: results.length,
          succeeded: results.filter((entry) => entry.status === 'succeeded').length,
          failed: results.filter((entry) => entry.status === 'failed').length,
        }
        const rows = resultFilter === 'all' ? results : results.filter((entry) => entry.status === resultFilter)
        const toolbar = h('div', { className: 'cpa-toolbar' },
          h('div', { className: 'cpa-toolbar-title' },
            h('b', null, t('tab.results'))),
          h('div', { className: 'cpa-seg', role: 'group' },
            [['all', t('filterAll')], ['succeeded', t('filterSucceeded')], ['failed', t('filterFailed')]].map(([key, label]) => h('button', {
              key, type: 'button', 'aria-pressed': resultFilter === key, className: resultFilter === key ? 'active' : '',
              onClick: () => setResultFilter(key),
            }, label, h('span', { className: 'n' }, String(counts[key]))))),
          h('button', { type: 'button', className: 'cpa-icon-btn', title: t('refreshHint'), 'aria-label': t('refresh'), disabled: refreshing, onClick: () => { void refreshData() } }, refreshing ? h(Spinner) : h(Icon, { name: 'refresh', size: 16 })),
          h('a', { className: 'cpa-btn secondary', href: `${BASE}/api/results/export.csv`, download: 'coupang-results.csv' }, h(Icon, { name: 'download', size: 14 }), t('resultsDownload')),
          h('button', { type: 'button', className: 'cpa-btn danger', disabled: savingFlag === 'results' || !results.length, onClick: () => setConfirmDelete('results') }, h(Icon, { name: 'trash', size: 14 }), t('deleteAll')))
        const table = h('div', { className: 'cpa-table-wrap' },
          h('table', { className: 'cpa-table', style: { minWidth: '1220px' } },
            h('colgroup', null,
              h('col', { style: { width: '104px' } }),
              h('col', { style: { width: '96px' } }),
              h('col', { style: { width: '84px' } }),
              h('col', { style: { width: '22%' } }),
              h('col', { style: { width: '142px' } }),
              h('col', { style: { width: '52px' } }),
              h('col', { style: { width: '60px' } }),
              h('col', null),
              h('col', { style: { width: '170px' } }),
              h('col', { style: { width: '118px' } }),
              h('col', { style: { width: '84px' } }),
              h('col', { style: { width: '40px' } })),
            h('thead', null, h('tr', null,
              h('th', null, t('col.status')),
              h('th', null, t('col.time')),
              h('th', null, t('col.store')),
              h('th', null, t('col.keyword')),
              h('th', null, `${t('col.product')} / ${t('col.item')}`),
              h('th', { className: 'center' }, t('col.quantity')),
              h('th', { className: 'num' }, t('col.elapsed')),
              h('th', null, t('col.reason')),
              h('th', null, t('col.order')),
              h('th', null, t('col.agent')),
              h('th', null, t('col.screens')),
              h('th', null, ''))),
            h('tbody', null, rows.map((entry) => {
              const params = entry.params || {}
              const res = entry.result || {}
              const shots = shotsOf(entry)
              const reason = errorText(entry.error)
              const notice = entry.agent_notice
              return h('tr', { key: entry.id },
                h('td', null, h(StatusChip, { status: entry.status, t })),
                h('td', null, h('span', { className: 'ellipsis mono' }, formatDateTime(entry.createdAt))),
                h('td', null, h('span', { className: 'ellipsis', title: params.mall_id || '' }, params.mall_name || params.mall_id || '')),
                h('td', null, h('span', { className: 'ellipsis', title: params.keyword || '' }, params.keyword || '')),
                h('td', null,
                  h('span', { className: 'ellipsis mono' }, params.product || ''),
                  h('span', { className: 'sub mono' }, params.item || '')),
                h('td', { className: 'center' }, String(params.quantity || 1)),
                h('td', { className: 'num mono' }, formatElapsed(entry.elapsed ?? res.elapsed_sec ?? 0)),
                h('td', null, reason
                  ? h('div', { className: 'cpa-reason', title: reason },
                    h('span', { className: 'ellipsis' }, entry.error.message || reason),
                    isZhanfuConnError(entry.error) && conn !== 'connected'
                      ? h('span', null, h('button', { type: 'button', className: 'cpa-link-btn', disabled: zhanfuBlocked || zhanfuRestartRunning, onClick: () => { setZhanfuError(''); setConfirmZhanfu(true) } }, t('zhanfuRestart')))
                      : (entry.error.hint ? h('span', { className: 'sub' }, entry.error.hint) : null))
                  : h('span', { className: 'cpa-muted' }, '—')),
                h('td', null, res.order && res.order.orderId
                  ? h('div', { className: 'cpa-reason', title: res.order.orderUrl || res.order.orderId },
                    h('span', { className: 'ellipsis mono' }, res.order.accountNumber || (res.order.status === 'paid' ? t('orderPaid') : t('orderUnknown'))),
                    h('span', { className: 'sub' }, `${res.order.bankName || t('orderId')} · ${res.order.orderId}`),
                    h('button', {
                      type: 'button', className: 'cpa-link-btn',
                      onClick: () => setOrderResult({ order: res.order, params: entry.params || {}, runId: entry.id, createdAt: entry.createdAt }),
                    }, t('orderResult')))
                  : h('span', { className: 'cpa-muted' }, '—')),
                h('td', null, notice && notice.at
                  ? h('span', {
                    className: `cpa-agent ${notice.ok ? 'ok' : 'bad'}`,
                    title: `${notice.sessionId || '-'} · ${notice.ok ? t('agentNotified') : (notice.error || t('agentSkipped'))}`,
                  }, h(Icon, { name: notice.ok ? 'check' : 'x', size: 13, stroke: 2 }), formatAgentNotice(notice))
                  : h('span', { className: 'cpa-muted' }, '—')),
                h('td', null, shots.length
                  ? h('button', { type: 'button', className: 'cpa-shot-btn', 'data-cpa-shots': '', title: t('openImage'), onClick: () => openViewer(entry.id, shots, shots.length - 1) },
                    h(Icon, { name: 'image', size: 13 }), String(shots.length))
                  : h('span', { className: 'cpa-muted' }, '—')),
                h('td', null, h('div', { className: 'cpa-row-actions' },
                  h('button', { type: 'button', className: 'cpa-icon-btn', title: t('openDetail'), 'aria-label': t('openDetail'), onClick: () => openResultDetail(entry) }, h(Icon, { name: 'doc', size: 15 })))))
            }))))
        return h('section', { className: 'cpa-card' },
          toolbar,
          pageError ? h('div', { className: 'cpa-error', role: 'alert' }, h(Icon, { name: 'alertCircle', size: 16 }), pageError) : null,
          renderBatchStrip(),
          results.length
            ? (rows.length ? table : h(EmptyState, { icon: 'list', title: t('noFiltered') }))
            : h(EmptyState, {
              icon: 'list', title: t('noResults'), desc: t('noResultsDesc'),
              actions: [h('button', { key: 'go', type: 'button', className: 'cpa-btn secondary', onClick: () => setTab('single') }, h(Icon, { name: 'play', size: 14 }), t('tab.single'))],
            }))
      }

      // ── settings ──

      const renderZhanfuState = () => {
        let tone = ''
        let title = t('zhanfuStatusChecking')
        let detail = ''
        if (zhanfuRestartRunning) {
          tone = 'warn'
          title = t('connRestarting')
          const restart = zhanfu.restart
          detail = ZF_PHASES.includes(restart.phase) ? t(`zf.phase.${restart.phase}`, { port: restart.port || zhanfuPort }) : (restart.message || '')
        } else if (zhanfuFetchError) {
          tone = 'bad'
          title = t('zhanfuStatusFailed')
          detail = zhanfuFetchError
        } else if (zhanfu) {
          tone = zhanfu.webdriver ? 'ok' : (zhanfu.listening ? 'warn' : 'bad')
          title = zhanfu.webdriver ? t('zhanfuConnected') : t('zhanfuNormal')
          detail = zhanfu.webdriver ? `127.0.0.1:${zhanfu.port}` : (zhanfu.running ? t('zhanfuRunningNormal') : t('zhanfuStopped'))
        }
        return h('div', { className: 'cpa-zf-state', title: zhanfu && zhanfu.exe ? zhanfu.exe : undefined },
          zhanfuRestartRunning ? h(Spinner) : h('span', { className: `cpa-dot ${tone}` }),
          h('div', { className: 'cpa-set-text' }, h('b', null, title), detail ? h('span', null, detail) : null),
          zhanfuButton(''))
      }

      const renderSettingsTab = () => {
        if (!settings) {
          return h('section', { className: 'cpa-card' }, h('div', { className: 'cpa-empty-state' }, h(Spinner)))
        }
        const engine = health && health.engine
        const syncInfo = health && health.storeSync
        const storeSyncText = storeSyncing
          ? t('storeSyncing')
          : storeSyncError
            ? t('storeSyncError', { reason: storeSyncError })
            : !syncInfo
              ? t('checking')
              : syncInfo.ok
                ? t('storeSyncOk', { count: syncInfo.autoCount })
                : syncInfo.pending
                  ? t('storeSyncPending')
                  : t('storeSyncError', { reason: syncInfo.error || '' })
        const updateBusyNow = updateInfo?.applying ? 'apply' : updateInfo?.checking ? 'check' : updateBusy
        const updateStatusText = updateBusyNow === 'apply'
          ? t('updateApplying')
          : updateBusyNow === 'check'
            ? t('updateChecking')
            : updateError || updateInfo?.lastError
              ? t('updateError', { reason: updateError || updateInfo.lastError })
              : updateInfo?.available
                ? t('updateAvailable', { version: updateInfo.latestVersion })
                : updateInfo?.lastAppliedVersion
                  ? t('updateApplied', { version: updateInfo.lastAppliedVersion })
                  : updateInfo?.lastCheckedAt
                    ? t('updateUpToDate')
                    : t('updateIdle')
        const renderUpdateCard = () => h('section', { className: 'cpa-card' },
          h('div', { className: 'cpa-card-head' }, h('h2', null, t('updateTitle'))),
          h('dl', { className: 'cpa-kv', style: { margin: 0 } },
            h('dt', null, t('updateInstalled')),
            h('dd', null, `v${updateInfo?.installedVersion || updateInfo?.installed || '…'}`),
            updateInfo?.latestVersion
              ? [h('dt', { key: 'latest-label' }, t('updateLatest')), h('dd', { key: 'latest-value' }, `v${updateInfo.latestVersion}`)]
              : null),
          h('div', { className: 'cpa-set-row', style: { marginTop: '10px' } },
            h('div', { className: 'cpa-set-text' }, h('b', null, t('updateAuto')), h('span', null, t('updateAutoHint'))),
            h(Switch, { checked: settings.auto_update !== false, label: t('updateAuto'), onChange: (checked) => updateSettings({ auto_update: checked }) })),
          h('div', { className: 'cpa-hint', style: { padding: '8px 0 0' }, role: 'status' }, updateStatusText),
          h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' } },
            h('button', {
              type: 'button', className: 'cpa-btn sm secondary', disabled: Boolean(updateBusyNow),
              onClick: () => { void checkForUpdates() },
            }, updateBusyNow === 'check' ? h(Spinner) : null, updateBusyNow === 'check' ? t('updateChecking') : t('updateCheck')),
            updateInfo?.available
              ? h('button', {
                type: 'button', className: 'cpa-btn sm primary', disabled: Boolean(updateBusyNow),
                onClick: () => { void applyUpdateNow() },
              }, updateBusyNow === 'apply' ? h(Spinner) : null, updateBusyNow === 'apply' ? t('updateApplying') : t('updateApply'))
              : null))
        return h('div', { className: 'cpa-col' },
          settingsError ? h('div', { className: 'cpa-error', role: 'alert' }, h(Icon, { name: 'alertCircle', size: 16 }), settingsError) : null,
          h('div', { className: 'cpa-settings' },
            h('section', { className: 'cpa-card' },
              h('div', { className: 'cpa-card-head' }, h('h2', null, t('settingsRun'))),
              h('p', { className: 'cpa-card-desc' }, t('settingsRunDesc')),
              h('div', { className: 'cpa-set-row' },
                h('div', { className: 'cpa-set-text' }, h('b', null, t('browse')), h('span', null, t('browseHint'))),
                h(Switch, { checked: settings.browse, label: t('browse'), onChange: (checked) => updateSettings({ browse: checked }) })),
              h('div', { className: 'cpa-set-row' },
                h('div', { className: 'cpa-set-text' }, h('b', null, t('pages'))),
                h('select', {
                  className: 'cpa-select', value: String(settings.pages), 'aria-label': t('pages'),
                  onChange: (event) => updateSettings({ pages: Number(event.target.value) }),
                }, [1, 2, 3, 4, 5].map((value) => h('option', { key: value, value: String(value) }, String(value))))),
              h('div', { className: 'cpa-set-row' },
                h('div', { className: 'cpa-set-text' }, h('b', null, t('addToCart'))),
                h(Switch, { checked: settings.add_to_cart, label: t('addToCart'), onChange: (checked) => updateSettings({ add_to_cart: checked }) })),
              h('div', { className: 'cpa-set-row' },
                h('div', { className: 'cpa-set-text' }, h('b', null, t('goCheckout')),
                  settings.go_checkout && !settings.add_to_cart ? h('span', { style: { color: 'var(--dsw-alias-state-warn-label)' } }, t('checkoutRequired')) : null),
                h(Switch, { checked: settings.go_checkout, label: t('goCheckout'), onChange: (checked) => updateSettings({ go_checkout: checked }) })),
              h('div', { className: 'cpa-set-row' },
                h('div', { className: 'cpa-set-text' }, h('b', null, t('goOrder')), h('span', null, t('goOrderHint')),
                  !settings.go_checkout || !settings.add_to_cart ? h('span', { style: { color: 'var(--dsw-alias-state-warn-label)' } }, t('goOrderRequired')) : null),
                h(Switch, {
                  checked: Boolean(settings.go_order), label: t('goOrder'), disabled: !settings.go_checkout || !settings.add_to_cart,
                  onChange: (checked) => updateSettings({ go_order: checked }),
                })),
              h('div', { className: 'cpa-set-row' },
                h('div', { className: 'cpa-set-text' }, h('b', null, t('fastOrder')), h('span', null, t('fastOrderHint'))),
                h(Switch, {
                  checked: settings.fast_order !== false, label: t('fastOrder'), disabled: !settings.go_order,
                  onChange: (checked) => updateSettings({ fast_order: checked }),
                })),
              h('div', { className: 'cpa-set-row' },
                h('div', { className: 'cpa-set-text' }, h('b', null, t('blockImages')), h('span', null, t('blockImagesHint'))),
                h(Switch, {
                  checked: settings.block_images === true, label: t('blockImages'),
                  onChange: (checked) => updateSettings({ block_images: checked }),
                })),
              h('div', { className: 'cpa-set-row' },
                h('div', { className: 'cpa-set-text' }, h('b', null, t('concurrency')), h('span', null, t('concurrencyHint'))),
                h('select', {
                  className: 'cpa-select', value: String(settings.concurrency), 'aria-label': t('concurrency'),
                  onChange: (event) => updateSettings({ concurrency: Number(event.target.value) }),
                }, [1, 2, 3, 4].map((value) => h('option', { key: value, value: String(value) }, String(value)))))),
            h('div', { className: 'cpa-col' },
              h('section', { className: 'cpa-card' },
                h('div', { className: 'cpa-card-head' }, h('h2', null, t('settingsZhanfu'))),
                h('p', { className: 'cpa-card-desc' }, t('settingsZhanfuDesc')),
                renderZhanfuState(),
                h('div', { className: 'cpa-hint', style: { marginTop: 0, padding: '6px 2px 0' } }, zhanfuBlocked ? t('zhanfuBusy') : t('zhanfuHint')),
                h('div', { className: 'cpa-set-block' },
                  h('label', { className: 'cpa-label', htmlFor: 'cpa-port' }, t('apiPort')),
                  h('input', {
                    id: 'cpa-port', className: 'cpa-input mono', value: String(settings.api_port ?? 12678), inputMode: 'numeric',
                    style: { maxWidth: '160px' },
                    onChange: (event) => updateSettings({ api_port: event.target.value.replace(/[^\d]/g, '') }),
                  })),
                h('div', { className: 'cpa-set-block' },
                  h('label', { className: 'cpa-label', htmlFor: 'cpa-exe' }, t('zhanfuExe')),
                  h('input', {
                    id: 'cpa-exe', className: 'cpa-input mono', value: String(settings.zhanfu_exe ?? ''), spellCheck: false,
                    placeholder: 'C:\\Program Files\\ZhanFu\\站斧.exe',
                    onChange: (event) => updateSettings({ zhanfu_exe: event.target.value }),
                  }),
                  h('div', { className: 'cpa-hint' }, t('zhanfuExeHint')))),
              h('section', { className: 'cpa-card' },
                h('div', { className: 'cpa-card-head' }, h('h2', null, t('settingsEnv'))),
                h('dl', { className: 'cpa-kv', style: { margin: 0 } },
                  h('dt', null, t('healthEngine')),
                  h('dd', null, engine ? (engine.ok ? `playwright-core ${engine.version}` : `${t('down')} ${engine.hint || ''}`) : t('checking')),
                  h('dt', null, t('healthStores')),
                  h('dd', null, health ? t('storesCount', { count: health.stores }) : t('checking')),
                  health && health.runsRoot ? [h('dt', { key: 'rt' }, t('runsFolder')), h('dd', { key: 'rd', className: 'mono', style: { fontSize: '12px' } }, health.runsRoot)] : null),
                h('div', { className: 'cpa-set-row', style: { marginTop: '10px' } },
                  h('div', { className: 'cpa-set-text' }, h('b', null, t('storeSyncTitle')), h('span', null, storeSyncText)),
                  h('button', {
                    type: 'button', className: 'cpa-btn sm secondary', disabled: storeSyncing,
                    onClick: () => { void refreshStoreCatalog() },
                  }, storeSyncing ? h(Spinner) : null, storeSyncing ? t('storeSyncing') : t('storeSyncButton')))),
              renderUpdateCard())),
          h('div', { className: 'cpa-savebar' },
            settingsDirty
              ? h('span', { className: 'cpa-dirty' }, h('span', { className: 'cpa-dot warn' }), t('unsaved'))
              : h('span', { className: 'cpa-muted' }),
            settingsDirty ? h('button', { type: 'button', className: 'cpa-btn ghost', onClick: () => { setSettings(savedSettings); setSettingsError('') } }, t('cancelAction')) : null,
            h('button', {
              type: 'button', className: 'cpa-btn md primary', disabled: savingFlag === 'settings' || !settingsDirty,
              onClick: () => { void saveSettings() },
            }, savingFlag === 'settings' ? h(Spinner) : null, savingFlag === 'settings' ? t('saving') : t('save'))))
      }

      // ── dialogs ──

      const renderViewer = () => {
        if (!viewer) return null
        const name = viewer.names[viewer.index]
        const label = t(SHOT_LABELS[name] || 'screenshots')
        const go = (delta) => setViewer({ ...viewer, index: (viewer.index + delta + viewer.names.length) % viewer.names.length })
        return h(Modal, { onClose: () => setViewer(null) },
          h('div', { className: 'cpa-viewer', role: 'dialog', 'aria-modal': true, 'aria-label': label },
            h('div', { className: 'cpa-viewer-head' },
              h('b', null, label),
              h('span', { className: 'cpa-muted' }, `${viewer.index + 1} / ${viewer.names.length}`),
              h('a', { className: 'cpa-btn sm ghost', href: shotUrl(viewer.runId, name), target: '_blank', rel: 'noreferrer' }, h(Icon, { name: 'external', size: 14 }), t('openOriginal')),
              h('button', { type: 'button', className: 'cpa-icon-btn', title: t('close'), 'aria-label': t('close'), onClick: () => setViewer(null) }, h(Icon, { name: 'x', size: 16 }))),
            h('div', { className: 'cpa-viewer-stage' },
              h('img', { src: shotUrl(viewer.runId, name), alt: label }),
              viewer.names.length > 1 ? h('button', { type: 'button', className: 'cpa-viewer-nav prev', title: t('prev'), 'aria-label': t('prev'), onClick: () => go(-1) }, h(Icon, { name: 'chevronLeft', size: 18 })) : null,
              viewer.names.length > 1 ? h('button', { type: 'button', className: 'cpa-viewer-nav next', title: t('next'), 'aria-label': t('next'), onClick: () => go(1) }, h(Icon, { name: 'chevronRight', size: 18 })) : null),
            viewer.names.length > 1
              ? h('div', { className: 'cpa-thumbs' }, viewer.names.map((entry, index) => h('button', {
                key: entry, type: 'button', className: `cpa-thumb ${index === viewer.index ? 'active' : ''}`,
                onClick: () => setViewer({ ...viewer, index }),
              }, h('img', { src: shotUrl(viewer.runId, entry), alt: '' }), h('span', null, t(SHOT_LABELS[entry] || 'screenshots')))))
              : null))
      }

      const renderUpload = () => {
        if (!uploadOpen) return null
        const pick = (file) => { if (file) { setUploadFile(file); setUploadError('') } }
        return h(Modal, { onClose: closeUpload },
          h('div', { className: 'cpa-dialog', role: 'dialog', 'aria-modal': true, 'aria-label': t('excelUpload') },
            h('div', { className: 'cpa-dialog-head' },
              h('h3', null, t('excelUpload')),
              h('button', { type: 'button', className: 'cpa-icon-btn', title: t('close'), 'aria-label': t('close'), onClick: closeUpload }, h(Icon, { name: 'x', size: 16 }))),
            h('p', { className: 'cpa-dialog-desc' }, t('uploadDesc')),
            h('div', { className: 'cpa-up-step' },
              h('b', null, t('uploadStep1')),
              h('div', null, h('a', { className: 'cpa-btn sm secondary', href: `${BASE}/api/requests/template.xlsx`, download: 'coupang-requests-template.xlsx' }, h(Icon, { name: 'download', size: 14 }), t('templateDownload'))),
              h('span', { className: 'cpa-muted' }, t('uploadColumns'))),
            h('div', { className: 'cpa-up-step' },
              h('b', null, t('uploadStep2')),
              h('label', {
                className: `cpa-drop${dragOver ? ' over' : ''}${uploadFile ? ' has-file' : ''}`,
                onDragOver: (event) => { event.preventDefault(); setDragOver(true) },
                onDragLeave: () => setDragOver(false),
                onDrop: (event) => { event.preventDefault(); setDragOver(false); pick(event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]) },
              },
              h(Icon, { name: uploadFile ? 'doc' : 'upload', size: 20 }),
              uploadFile ? h('b', null, uploadFile.name) : h('span', null, t('dropHint')),
              h('input', {
                type: 'file', accept: '.xlsx,.xlsm,.csv', style: { display: 'none' },
                onChange: (event) => {
                  pick(event.target.files?.[0] ?? null)
                  event.target.value = ''
                },
              }))),
            uploadError ? h('p', { className: 'cpa-dialog-error', role: 'alert' }, uploadError) : null,
            h('div', { className: 'cpa-dialog-actions' },
              h('button', { type: 'button', className: 'cpa-btn secondary', onClick: closeUpload }, t('cancelAction')),
              h('button', {
                type: 'button', className: 'cpa-btn primary', disabled: !uploadFile || uploading,
                onClick: () => { void importFile(uploadFile) },
              }, uploading ? h(Spinner) : null, uploading ? t('uploading') : t('uploadAction')))))
      }

      const renderConfirmZhanfu = () => {
        if (!confirmZhanfu) return null
        return h(Modal, { onClose: () => setConfirmZhanfu(false) },
          h('div', { className: 'cpa-dialog', role: 'alertdialog', 'aria-modal': true, 'aria-label': t('zhanfuRestart') },
            h('div', { className: 'cpa-dialog-head' },
              h('h3', null, t('zhanfuRestart')),
              h('button', { type: 'button', className: 'cpa-icon-btn', title: t('close'), 'aria-label': t('close'), onClick: () => setConfirmZhanfu(false) }, h(Icon, { name: 'x', size: 16 }))),
            h('p', { className: 'cpa-dialog-desc' }, h('b', null, t('zhanfuConfirm'))),
            h('p', { className: 'cpa-dialog-desc' }, t('zhanfuConfirmDesc', { port: zhanfuPort })),
            zhanfuBlocked ? h('p', { className: 'cpa-dialog-error' }, t('zhanfuBusy')) : null,
            h('div', { className: 'cpa-dialog-actions' },
              h('button', { type: 'button', className: 'cpa-btn secondary', onClick: () => setConfirmZhanfu(false) }, t('cancelAction')),
              h('button', {
                type: 'button', className: 'cpa-btn danger-solid', disabled: zhanfuBlocked || zhanfuRestartRunning,
                onClick: () => { void restartZhanfu() },
              }, t('zhanfuConfirmAction')))))
      }

      const renderConfirmDelete = () => {
        if (!confirmDelete) return null
        return h(Modal, { onClose: () => setConfirmDelete(null) },
          h('div', { className: 'cpa-dialog', role: 'alertdialog', 'aria-modal': true, 'aria-label': t('deleteAll') },
            h('div', { className: 'cpa-dialog-head' },
              h('h3', null, t('deleteAll')),
              h('button', { type: 'button', className: 'cpa-icon-btn', title: t('close'), 'aria-label': t('close'), onClick: () => setConfirmDelete(null) }, h(Icon, { name: 'x', size: 16 }))),
            h('p', { className: 'cpa-dialog-desc' },
              confirmDelete === 'requests'
                ? t('deleteRequestsConfirm', { count: requests.length })
                : t('deleteResultsConfirm', { count: results.length })),
            h('div', { className: 'cpa-dialog-actions' },
              h('button', { type: 'button', className: 'cpa-btn secondary', onClick: () => setConfirmDelete(null) }, t('cancelAction')),
              h('button', {
                type: 'button', className: 'cpa-btn danger-solid',
                onClick: () => { void (confirmDelete === 'requests' ? deleteAllRequests() : deleteAllResults()) },
              }, t('confirmDelete')))))
      }

      const renderConfirmReload = () => {
        if (!confirmReload) return null
        return h(Modal, { onClose: () => setConfirmReload(false) },
          h('div', { className: 'cpa-dialog', role: 'alertdialog', 'aria-modal': true, 'aria-labelledby': 'cpa-reload-title', 'aria-describedby': 'cpa-reload-desc' },
            h('div', { className: 'cpa-dialog-head' },
              h('h3', { id: 'cpa-reload-title' }, t('reloadPage')),
              h('button', { type: 'button', className: 'cpa-icon-btn', title: t('close'), 'aria-label': t('close'), onClick: () => setConfirmReload(false) }, h(Icon, { name: 'x', size: 16 }))),
            h('p', { id: 'cpa-reload-desc', className: 'cpa-dialog-desc' }, t('reloadUnsaved')),
            h('div', { className: 'cpa-dialog-actions' },
              h('button', { type: 'button', className: 'cpa-btn secondary', 'data-modal-initial-focus': '', onClick: () => setConfirmReload(false) }, t('cancelAction')),
              h('button', { type: 'button', className: 'cpa-btn primary', onClick: reloadWholePage }, t('reloadConfirmAction')))))
      }

      const renderOrderResult = () => {
        if (!orderResult) return null
        const order = orderResult.order || {}
        const params = orderResult.params || {}
        const waiting = order.status === 'waiting_deposit'
        const statusLabel = waiting ? t('orderWaiting') : order.status === 'paid' ? t('orderPaid') : t('orderUnknown')
        const fmtWon = (value) => value === null || value === undefined || value === ''
          ? '—' : `${Number(value).toLocaleString('ko-KR')}원`
        const kv = (rows) => h('dl', { className: 'cpa-kv', style: { margin: 0 } },
          rows.flatMap(([label, value, mono], index) => [
            h('dt', { key: `t${index}` }, label),
            h('dd', { key: `v${index}`, className: mono ? 'mono' : undefined }, value || '—'),
          ]))
        const orderRows = [
          [t('orderId'), order.orderId, true],
          order.orderedAtKst ? [t('orderOrderedAt'), order.orderedAtKst] : null,
          [t('orderStatusLabel'), `${statusLabel}${order.orderStatus ? ` (${order.orderStatus})` : ''}`],
          [t('col.store'), params.mall_name || params.mall_id],
          [t('orderProductName'), order.orderTitle],
          [t('quantity'), params.quantity != null ? String(params.quantity) : (order.products?.[0]?.quantity ?? '')],
          [t('col.product'), params.product, true],
          [t('col.item'), params.item, true],
        ].filter(Boolean)
        const paymentRows = [
          [t('paymentMethod'), (order.accountNumber || waiting) ? t('paymentBankTransfer') : (order.status === 'paid' ? t('orderPaid') : '')],
          [t('orderTotalAmount'), fmtWon(order.totalOrderAmount ?? order.depositAmount)],
          [t('depositAmount'), fmtWon(order.depositAmount)],
          [t('depositBank'), order.bankName],
          [t('depositAccount'), order.accountNumber, true],
          [t('depositor'), order.depositor],
          [t('depositDeadline'), order.deadlineKst],
        ]
        return h(Modal, { onClose: () => setOrderResult(null) },
          h('div', {
            className: 'cpa-dialog cpa-order-dialog', role: 'dialog', 'aria-modal': true,
            'aria-labelledby': 'cpa-order-result-title',
          },
          h('div', { className: 'cpa-dialog-head' },
            h('h3', { id: 'cpa-order-result-title' }, t('orderResultTitle')),
            h('button', {
              type: 'button', className: 'cpa-icon-btn', title: t('close'), 'aria-label': t('close'),
              onClick: () => setOrderResult(null),
            }, h(Icon, { name: 'x', size: 16 }))),
          h('div', { className: 'cpa-order-result-status' },
            h('span', { className: `cpa-chip ${waiting || order.status === 'paid' ? 'ok' : 'warn'}` }, statusLabel),
            h('span', { className: 'cpa-order-result-id mono' }, order.orderId || '—')),
          waiting ? h('div', { className: 'cpa-order-notice' },
            t('orderDepositNotice', {
              amount: Number(order.depositAmount ?? order.totalOrderAmount ?? 0).toLocaleString('ko-KR'),
              deadline: order.deadlineKst || '—',
            })) : null,
          h('div', { className: 'cpa-order-detail-grid' },
            h('section', { className: 'cpa-order-detail-section' },
              h('h4', null, t('orderInfoSection')), kv(orderRows)),
            h('section', { className: 'cpa-order-detail-section' },
              h('h4', null, t('paymentInfoSection')), kv(paymentRows))),
          (orderResult.runId || orderResult.createdAt || order.orderUrl) ? h('div', { className: 'cpa-order-result-foot' },
            orderResult.runId ? h('span', { className: 'cpa-muted' }, `${t('orderResultRunId')} ${orderResult.runId}`) : null,
            orderResult.createdAt ? h('span', { className: 'cpa-muted' }, `${t('orderResultExecutedAt')} ${formatDateTime(orderResult.createdAt)}`) : null,
            order.orderUrl ? h('a', { className: 'cpa-url', href: order.orderUrl, target: '_blank', rel: 'noreferrer' }, t('orderDetailLink')) : null) : null,
          h('div', { className: 'cpa-dialog-actions' },
            h('button', { type: 'button', className: 'cpa-btn primary', onClick: () => setOrderResult(null) }, t('close')))))
      }

      // ── page ──

      return h('div', { className: 'cpa-root' },
        h('style', null, css),
        h('div', { className: 'cpa-inner' },
          h('header', { className: 'cpa-head' },
            h('div', { className: 'cpa-head-text' },
              h('h1', null, t('title')),
              h('p', null, t('subtitle'))),
            h('div', { className: 'cpa-head-actions' },
              h('button', {
                type: 'button', className: 'cpa-btn secondary', disabled: reloading,
                'aria-busy': reloading, title: t('reloadHint'),
                onClick: requestReload,
              }, reloading ? h(Spinner) : h(Icon, { name: 'refresh', size: 14 }), reloading ? t('refreshing') : t('reloadPage')),
              renderConnPill())),
          renderCallout(),
          renderTabs(),
          tab === 'single' ? renderSingleTab() : null,
          tab === 'requests' ? renderRequestsTab() : null,
          tab === 'results' ? renderResultsTab() : null,
          tab === 'settings' ? renderSettingsTab() : null),
        notice ? h('div', { className: `cpa-toast${notice.tone === 'bad' ? ' bad' : ''}`, role: notice.tone === 'bad' ? 'alert' : 'status' },
          h(Icon, { name: notice.tone === 'bad' ? 'alertCircle' : 'check', size: 14 }), notice.text) : null,
        renderViewer(),
        renderUpload(),
        renderConfirmZhanfu(),
        renderConfirmDelete(),
        renderConfirmReload(),
        renderOrderResult())
    }

    // ─── 6. registration ───────────────────────────────────────────────────

    return {
      inject: ['slots', 'locale', 'layout'],
      apply(ctx) {
        const resumePanelAfterReload = takeReloadResumeFlag()
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, { ko, en, zh }), 'coupang-automation: dictionaries')
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 30,
          label: () => t('panel'),
          locale: NS,
        }, PanelIcon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, CoupangPanel))
        if (resumePanelAfterReload) {
          // 전체 화면 새로고침 뒤에는 대화가 아니라 이 패널과 보던 탭으로 돌아온다.
          ctx.effect(() => {
            let disposed = false
            let timer = null
            let attempts = 0
            const select = () => {
              if (disposed) return
              try {
                ctx.layout.selectPanel(PANEL_ID)
              } catch {
                attempts += 1
                if (attempts < 20) timer = setTimeout(select, 100)
              }
            }
            select()
            return () => {
              disposed = true
              if (timer) clearTimeout(timer)
            }
          }, 'coupang-automation: restore panel after reload')
        }
      },
    }
  },
})
