// Module → group → [label, view]. View: e:<entity>[?field=value] list · r:<report> · p:<page>.
const g = s => s.trim().split('\n').map(l => { const [name, rest] = l.trim().split(/:: /); return { name, items: rest.split(' | ').map(x => { const i = x.lastIndexOf('>'); return [x.slice(0, i).trim(), x.slice(i + 1).trim()]; }) }; });
export const MODULES = [
  { key: 'dashboard', name: '경영전략', desc: '경영 현황 · 전략지표', group: 'ERP', color: '#0b7fab', icon: 'gauge', groups: g(`
    경영전략:: 경영 현황 >r:ceo | 전략 지도 >p:strategy | AI 성적표 >r:aiscore | 운영 정책 >p:policy`) },
  { key: 'accounting', name: '회계·세무', desc: '전표 · 장부 · 신고', group: 'ERP', color: '#08704a', icon: 'calc', groups: g(`
    현황:: 현황 >r:accHome
    기초정보:: 거래처 >e:partner | 금융계좌 >e:bankacct | 카드 >e:card | 사업부·부서·프로젝트 >e:dimension | 법인구조 >e:corp | 계정과목 >e:account | 기초잔액 개시 >p:opening | 자동분개 >e:rule | 반복전표 >e:recurring | 환율 >e:fxrate | 전표 템플릿 >e:journaltpl | 회계설정 >p:accconfig | 운영 정책 >p:policy | 은행·카드·홈택스 연결 >p:cert?m=link | 공동인증서 >p:cert | 회계 활동로그 >r:audit?module=accounting
    자료수집:: 명세 조회 >e:stmt | 명세 업로드 >p:import?type=stmt | 파일로 가져오기 >p:import | 다른 프로그램에서 옮겨 오기 >p:import?mode=migrate | 수집분 대사 >r:stmtRecon | 자동전기 현황 >r:autoPost | 자동 확정 규칙 >e:rule?auto=1 | 수집 현황 >r:collect | 연동 설정 >p:connections | 외부장부 대사 >r:extRecon | 외부장부 잔액 입력 >e:extledger
    전표:: 전표입력 >p:journal | 매입매출전표 >e:trade | 전표조회 >e:journal | 미결전표함 >e:journal?status=임시 | 결의서 검토 >e:journal?status=임시&source=결의서
    장부:: 계정별원장 >r:ledger | 거래처원장 >r:partnerLedger | 계정별 거래처별 원장 >r:accPartner | 총계정원장 >r:general | 일계표/월계표 >r:daybook | 현금출납장 >r:ledger?account=101 | 분개장 >r:journalBook | 매입매출장 >r:tradeBook | 채권채무 연령분석 >r:aging | 채권 소멸시효 >r:arLimit | 잔액확인서 >r:confirm
    결산:: 합계잔액시산표 >r:trial | 장부 점검 >r:bookCheck | 고정자산 >e:asset | 기간비용 안분 >e:prepaid | 퇴직급여충당 확정 >r:retire | 기말 외화 평가 >e:fxitem | 기말 재고 >r:stockValue | 인건비 부채 대사 >r:laborRecon | 결산자료입력 >p:closing | 마감 >p:close
    재무제표:: 재무상태표 >r:bs | 손익계산서 >r:is | 현금흐름표 >r:cf | 자본변동표 >r:equity | 이익잉여금처분계산서 >r:retained | 이익잉여금 처분 >e:dividend | 주석 >e:fsnote | 감사 자료 묶음 >r:auditPack | 제조원가명세서 >r:cogm | 연결재무제표 >r:consol | 내부거래 제거 >e:elim
    예산·분석:: 예산관리 >e:budget | 예산 대비 실적 >r:budgetVs | 공헌이익 분석 >r:contribution | 부문별 손익 >r:segment
    자금:: 자금현황 >r:treasury | 자금일보 >r:cashDaily | 자금수지 예측 >r:cashForecast | 고정비 >e:fixedcost | 이체 실행 >e:transfer | 은행 일괄이체 자료 >r:bankFile | 어음관리 >e:note | 예적금 >e:deposit
    세무:: 세무 캘린더 >r:taxCal | 신고내역 >e:taxfile | 세금계산서 >e:trade?eTax=전자 | 현금영수증 >e:cashrcpt | 부가세 신고서 >r:vat | 부가세 조정 >e:vatadj | 세금계산서 합계표 >r:vatSum | 카드수령명세 >r:vatCard | 원천세 >r:wht | 지급명세서 >r:payReport | 법인·소득세 자료 >r:citax | 세무조정 >e:taxadj | 세무사 검토 >r:taxReview | 사무소 자료 요청 >e:taxreq | 수임처 현황 >e:client | 수임처 업무 >e:clientjob | 수임처 기장료 >r:clientFee`) },
  { key: 'sales', name: '영업', desc: '고객 · 견적 · 수주', group: 'ERP', color: '#b4530a', icon: 'trend', groups: g(`
    현황:: 현황 >r:salesHome
    기초정보:: 거래처 >e:partner | 영업 정보·원장 >r:partner360 | 단가정책 >e:price?side=판매 | 납품처 >e:shipto | 사업부·부서·프로젝트 >e:dimension | 운영 정책 >p:policy
    영업관리:: 잠재고객 >e:lead | 영업활동 >e:opp | 활동 기록 >e:activity | 견적 >e:quote | 수주 >e:order | 수금 >e:receipt | 사이트 매출 >e:sitesale | 판매계획 >e:salesplan | 판매 장려금 >e:rebate
    보고서:: 영업 코치 >r:salesCoach | 활동 분석 >r:actReport | 수주·출하 >r:orderReport | 매출 >r:salesReport | 채권 >r:aging?side=채권 | 담당자 성과판 >r:salesPerf | 계획 대비 실적 >r:planActual`) },
  { key: 'purchase', name: '구매', desc: '요청 · 발주 · 매칭', group: 'ERP', color: '#7a4fc4', icon: 'cart', groups: g(`
    현황:: 현황 >r:purchaseHome
    기초정보:: 거래처 >e:partner | 공급사 360 >r:supplier360 | 단가 분석 >r:priceTrend | 사업부·부서·프로젝트 >e:dimension | 운영 정책 >p:policy
    조달:: 구매요청 >e:preq | 견적 요청 >e:rfq | 발주 >e:po | 파이프라인 >r:pipeline | 입고검수 >e:grn | 반품 >e:preturn | 수입 통관 >e:customs
    정산:: 매입계산서 >e:pinv | 지급 >e:payment`) },
  { key: 'production', name: '생산', desc: '오더 · 자재 · 원가', group: 'ERP', color: '#3d5bb8', icon: 'gear', groups: g(`
    현황:: 현황 >r:prodHome
    기초정보:: 품목 >e:item | BOM·공정 >e:bom | 재료 구성 >r:bomTree | 작업장 >e:workcenter | 설비 >e:equipment | 금형·지그 >e:mold | 사업부·부서·프로젝트 >e:dimension | 운영 정책 >p:policy
    생산관리:: 소요계획 >r:mrp | 생산 일정판 >e:wo?view=gantt | 작업장 부하 >r:load | 생산오더 >e:wo | 현장 실적 >e:worklog | 현장 공용 단말 >p:kiosk | 외주가공 >e:subcon | QR 찍기 >p:scan | QR 라벨 >p:labels?type=wo | 원가계산 >r:costing
    품질:: 검사 현황 >r:qcReport | 검사 등록 >e:qc | 시정조치 >e:car | 로트 추적 >r:lotTrace | 불량코드 >e:ncode
    보고서:: 진행현황 >r:woProgress | 생산분석 >r:prodAnalysis | 납기준수 >r:otd | 작업실적현황 >r:worklogReport | 공정효율 >r:efficiency | 설비 종합효율 >r:oee | 설비 비가동 >e:downtime | 소요·투입현황 >r:issueReport`) },
  { key: 'logistics', name: '물류', desc: '재고 · 입출고 · 실사', group: 'ERP', color: '#0c7a72', icon: 'truck', groups: g(`
    현황:: 현황 >r:logiHome
    기초정보:: 품목 >e:item | 거래처 >e:partner | 창고 >e:warehouse | 보관 위치 >e:bin | 거래처 단가 >e:price | 사업부·부서·프로젝트 >e:dimension | 선택 리스트 >e:picklist | 사용자 정의 필드 >e:customfield
    출고관리:: 출고 요청 >e:outreq | 피킹 목록 >r:picking | 송장 등록 >e:tracking | 출고 전표 >e:move?kind=출고 | 판매 현황 >r:moveReport?kind=출고
    입고·보충:: 입고 실행 >e:inreq?status=승인 | 입고 요청 >e:inreq | 입고 전표 >e:move?kind=입고 | 재발주 제안 >r:reorder | 입고 현황 >r:moveReport?kind=입고
    재고관리:: 재고 현황 >r:stock | 입출고 전표 >e:move | 재고 실사 >e:count | 순환 실사 >r:cycleCount | 재고 분석 >r:stockAnalysis | 일별 재고·변동표 >r:stockDaily | 회계대사 >r:stockRecon | 판매구매집계표 >r:buySell | 생산 입출고 >r:moveReport?ref=WO | 반품 현황 >e:preturn | 기타 현황 >r:expiry | QR 찍기 >p:scan | QR 라벨 >p:labels?type=item
    설정:: 환경 설정 >p:policy | 운영 정책 >p:policy | 계정·권한 >p:perm`) },
  { key: 'rental', name: '렌탈', desc: '계약 · 자산 · 청구', group: 'ERP', color: '#4f7a13', icon: 'loop', groups: g(`
    현황:: 현황 >r:rentHome
    기초정보:: 거래처 >e:partner | 사업부·부서·프로젝트 >e:dimension | 운영 정책 >p:policy
    자산:: 자산 >e:rasset | 요금제 >e:rplan | 정비 오더 >e:rmaint
    계약:: 계약 >e:rcontract | 출고·회수 >e:rcontract?status=대기,렌탈중 | 만료·갱신 >r:rentExpiry
    청구:: 월 청구 >r:rentBilling | 청구 이력 >e:rbill | 보증금 >e:rdeposit
    분석:: 종합 >r:rentHome | 가동률 추이 >r:rentUtil | 자산 손익 >r:rentPnl`) },
  { key: 'hr', name: '인사', desc: '근태 · 연차 · 급여', group: 'ERP', color: '#a8327e', icon: 'users', groups: g(`
    현황:: 현황 >r:hrHome
    인사관리:: 채용 >e:recruit | 채용 공고 >e:jobpost | 근로계약서 >e:contract | 수정 확인신청 >e:profilereq | 인사기록 >e:employee | 인사 상세기록 >e:empinfo | 개인 평가 >e:appraisal | 인사발령 >e:order2 | 부서 >e:dept | 증명서 발급 >e:cert | 근로자명부 >r:roster | 법정 의무교육 >e:training | 인사통계 >r:hrStats | 직위체계 >e:rank | 운영 정책 >p:policy
    근태관리:: 근태 관리 >r:attendMonth | 근태 기록 >e:attend | 정정 요청 >e:attfix | 연차 관리 >r:leaveBalance | 연차 사용계획 >e:leaveplan | 휴가 내역 >e:leave | 공휴일·회사 휴일 >e:holiday | 대체휴가 발생 >e:compday | 근무제 설정 >e:workgroup | 근무제 변경 >e:groupmove | 출퇴근 폰 >e:punchdev | 출퇴근 장소 >e:punchsite | 근태기기 연동 >e:attdevice | 기기 출퇴근 기록 >e:punchlog
    급여:: 급여대장 >r:payroll | 급여명세 >e:payslip | 일용·사업·기타소득 지급대장 >e:otherpay | 4대보험 고지 >e:inotice | 프로젝트별 인건비 >r:laborCost | 배부 검토 >e:alloc | 급여 프로필 >r:payProfile | 호봉표 >e:paystep | 급여항목 >e:payitem | 4대보험 요율 >e:rateset | 최저임금 >e:minwage
    신고·정산:: 4대보험 신고 >e:insreport | 4대보험 신고 자료 >r:insFile | 연말정산 >e:yearend | 퇴직급여충당 >r:retire | 퇴직연금 DC 원장 >e:dcledger | 퇴직정산 >e:severance`) },
  { key: 'ga', name: '총무', desc: '자산 · 계약 · 시설', group: 'ERP', color: '#76603f', icon: 'building', groups: g(`
    현황:: 현황 >r:gaHome
    자산·비품:: 자산대장 >e:asset | 감가현황 >r:depreciation | 재물조사 >e:assetcheck | QR 찍기 >p:scan | QR 라벨 >p:labels?type=asset | 차량 >e:vehicle | 차량 운행일지 >e:drive | 차량 손금 한도 >r:carLimit | 부동산 >e:property | 간주임대료 >r:rentDeemed | 소모품 >e:supply
    계약·문서:: 계약관리 >e:gacontract | 보험 >e:insurance | 인감·직인 >e:seal | 인증·증명 >e:license | 지식재산권 >e:ip
    시설·운영:: 공과금 >e:utility | 공과금 장부 >r:utilBook | 점검·유지보수 >e:facility | 통신회선 >e:telecom | 출입·방문 >e:visit | 택배·우편 >e:parcel | 경조사비 >e:welfare | 경조 규정 >e:welfarerule
    지배구조:: 주주명부 >r:shareholders | 주식 등록 >e:shareholder | 주총·이사회 >e:meeting
    운영 정책:: 운영 정책 >p:policy`) },
  { key: 'messenger', name: '메신저', desc: '채널 · DM · 봇', group: '그룹웨어', color: '#0a43c2', icon: 'chat', groups: g(`
    메신저:: 대화 >p:messenger | 운영 정책 >p:policy`) },
  { key: 'mail', name: '메일', desc: '사내 메일 · 발송', group: '그룹웨어', color: '#925f08', icon: 'mail', groups: g(`
    메일:: 메일함 >p:mail`) },
  { key: 'approval', name: '전자결재', desc: '기안 · 결재', group: '그룹웨어', color: '#c8281e', icon: 'check', groups: g(`
    결재함:: 결재함 >p:approval
    전자결재:: 새 기안 >p:draft | 접수함 >p:approval?box=recv | 외부 문서 접수·발송 >e:extdoc | 문서대장 >r:docRegistry | 휴가 캘린더 >e:leave?view=cal | 부재중 위임 >e:deleg | 통계 >r:docStats | 전표 반출 >r:docJournal | 양식 관리 >e:form | 전결규정 >e:approvalrule | 운영 정책 >p:policy`) },
  { key: 'work', name: '업무관리', desc: '업무 · 목표 · 성과', group: '그룹웨어', color: '#5b4ac7', icon: 'list', groups: g(`
    홈:: 할 일 >r:workHome | 전사 현황 >r:workOverview
    업무:: 내 업무 >e:task?assignee=me | 내가 맡긴 업무 >e:task?reporter=me | 부서 보드 >e:task?view=board | 전체 업무 >e:task | 업무 보고 >e:report | 팀 보고 >r:teamReports
    프로젝트:: 프로젝트 목록 >e:project | 타임라인 >e:project?view=gantt | 워크로드 >r:workload
    목표:: 회사 목표 >e:goal | 목표 트리 >e:goal?view=tree | 전략 지도 >p:strategy | 고객 정의 >e:persona | 부서 루틴 >e:routine
    성과:: 핵심지표(KPI) >e:kpi | 성적표 >r:scorecard
    자동화:: 템플릿 >e:tasktpl | 규칙 >e:taskrule | 반복 >e:repeat
    설정:: 운영 정책 >p:policy | 성적표 비중 >p:policy?m=score | 평가 기준 >e:rubric | 태그·필드 >e:tag`) },
  { key: 'portal', name: '포털', desc: '공지 · 내 정보 · 자료', group: '그룹웨어', color: '#0d6f86', icon: 'megaphone', groups: g(`
    홈:: 홈 >p:home | 시작 안내 >p:start
    소통:: 공지사항 >e:notice | 게시판 >e:post | 경조사 안내 >e:congrats | 설문 >p:polls | 기능·업데이트 >p:updates | 고객센터 >e:ticket
    내 정보:: 내 근태 >p:myattend | 내 연차 >r:myLeave | 연차 사용계획 >e:leaveplan?employee=me | 대체휴가 신청 >e:compday?employee=me | 내 급여명세 >e:payslip?employee=me | 내 연말정산 >e:yearend?employee=me | 내 인사카드 >p:mycard | 증명서·서류 >e:cert?employee=me | 내 근로계약서 >e:contract?employee=me | 내 의무교육 >e:training?employee=me | 내 평가 >e:appraisal?employee=me | 내 AI 연결 >p:myai | 내 프로필 설정 >p:profile
    예약·일정:: 예약 >e:reservation?view=cal | 내 일정 >e:schedule?view=cal
    자료:: 자료실 >e:library | 위키 >e:wiki | 문서함 >e:document | 회의 녹음 >p:meet | 파일공유방 >e:share | 계정금고 >e:vault
    조직·앱:: 조직도 >p:org | 비상연락망 >r:emergency | 앱 다운로드 >p:apps | 외부 연동 >e:integration`) },
  { key: 'system', name: '시스템', desc: '회원 · 권한 · 감사', group: '관리', color: '#4b5768', icon: 'shield', groups: g(`
    회사:: 회사정보 >p:company | 시스템 정책 >p:policy
    사람·권한:: 권한관리 >p:perm | 권한 승인 대기 >p:permreq | 권한 재확인 >r:permReview | 로그인 기기 >e:device | 외부 계정 >e:extuser | 로그인 방식 >p:policy?m=login | 회사 계정 로그인 >p:ssocfg | 접속 제한 >p:policy?m=network
    기능·연동:: AI 연결 >p:aiconfig | API 키 >p:apikeys | 기존 DB에서 가져오기 >p:dbimport | 메일 발송 서버 >p:mailcfg | 외부 연동 >e:integration | 검색 색인 >r:searchIndex | 백업 >p:backup | 새 버전 설치 >p:update
    감사·비용:: 활동로그 >r:audit | 사용 현황 >r:usage | 내부통제 >e:control | 개인정보 파기 기록 >e:purgelog | 법적 보존 >e:hold | 지원 접속 >e:support
    고객·구독:: 구독 >e:subscription | 세무사 연결 >e:agent?kind=세무사 | 세무사무소 >e:agent?kind=세무사무소 | BPO 연결 >e:agent?kind=BPO | BPO 고객사 현황 >e:client`) },
];
// What a small company opens in an ordinary month. The rest stays one press away, and search always finds everything.
const often = Object.entries({
  accounting: '현황|거래처|금융계좌|카드|은행·카드·홈택스 연결|명세 조회|명세 업로드|전표입력|매입매출전표|전표조회|계정별원장|거래처원장|채권채무 연령분석|합계잔액시산표|고정자산|마감|재무상태표|손익계산서|자금현황|고정비|이체 실행|세무 캘린더|세금계산서|부가세 신고서|원천세',
  sales: '현황|거래처|잠재고객|영업활동|견적|수주|수금|매출|채권', purchase: '현황|거래처|구매요청|발주|입고검수|매입계산서|지급', production: '현황|품목|BOM·공정|소요계획|생산오더|현장 실적|원가계산|검사 등록|진행현황',
  logistics: '현황|품목|거래처|창고|출고 요청|출고 전표|입고 요청|입고 전표|재고 현황|재고 실사|재발주 제안', rental: '현황|거래처|자산|요금제|정비 오더|계약|출고·회수|만료·갱신|월 청구|보증금',
  hr: '현황|근로계약서|인사기록|부서|증명서 발급|근태 관리|연차 관리|휴가 내역|급여대장|급여명세|4대보험 신고|연말정산|퇴직정산', ga: '현황|자산대장|차량|차량 운행일지|소모품|계약관리|보험|공과금|택배·우편',
  approval: '결재함|새 기안|접수함|문서대장|휴가 캘린더|부재중 위임', work: '할 일|내 업무|내가 맡긴 업무|전체 업무|업무 보고|프로젝트 목록|회사 목표|반복',
  portal: '홈|시작 안내|공지사항|게시판|기능·업데이트|내 근태|내 연차|내 급여명세|증명서·서류|내 프로필 설정|예약|내 일정|자료실|문서함|계정금고|조직도|앱 다운로드', system: '회사정보|시스템 정책|권한관리|로그인 방식|메일 발송 서버|백업|새 버전 설치|활동로그',
}).map(([k, v]) => [k, new Set(v.split('|'))]);
export const OFTEN = Object.fromEntries(often);
export const COLORS = Object.fromEntries(MODULES.map(m => [m.key, m.color]));

export { POLICIES } from './policies.mjs';
export const viewOf = s => { const [, t, name, q] = s.match(/^(\w):(\w+)(?:\?(.*))?$/); return { t, name, q: Object.fromEntries(new URLSearchParams(q || '')) }; };
