// Entity definitions shared by the server (validation, permissions) and the client (forms, lists).
// Field DSL: "key:label" + flags. * required, # number, ~ date, ^ time, ! long text, ? yes/no,
// =a,b select, @entity reference, & file. Example: "amount:금액*#"
export const parseField = s => {
  const m = s.match(/^(\w+):([^*#~^!?=@&]+)([*#~^!?&]*)(?:=(.*)|@(\w+))?$/);
  if (!m) throw new Error('bad field: ' + s);
  const [, key, label, flags, opts, ref] = m, has = c => flags.includes(c);
  return { key, label, required: has('*'), opts: opts?.split(','), ref,
    type: ref ? 'ref' : opts ? 'select' : has('#') ? 'number' : has('~') ? 'date' : has('^') ? 'time' : has('!') ? 'text' : has('?') ? 'bool' : has('&') ? 'file' : 'string' };
};
const F = s => s.split('|').map(parseField);
export const E = Object.create(null);
// flow: { fromStatus: [[button, toStatus]] }  ·  do: [[button, command, allowedStatuses]]
const def = (key, module, label, fields, o = {}) => {
  const st = o.st?.split(',');
  E[key] = { key, module, label, title: 'name', ...o, fields: F(fields), lines: o.lines && F(o.lines), st, do: o.do || [], flow: o.flow || {} };
};
const master = { master: true };

// ── shared masters ──
def('partner', 'sales', '거래처', 'code:거래처코드|name:거래처명*|bizno:사업자번호|kind:구분=매출처,매입처,매출·매입처,금융기관,기타|ceo:대표자|tel:연락처|email:이메일|address:주소|item:종목|credit:여신한도#|terms:결제조건=즉시,15일,30일,60일,90일|payDays:결제기한(일, 적으면 결제조건보다 우선)#|grade:등급=A,B,C,D|owner:담당자@employee|alias:검색어|note:비고!', { ...master, st: '사용,중지,휴업,폐업', flow: { 사용: [['사용중지', '중지'], ['휴업', '휴업'], ['폐업', '폐업']], 중지: [['다시 사용', '사용']], 휴업: [['다시 사용', '사용'], ['폐업', '폐업']], 폐업: [['다시 사용', '사용']] } });
def('item', 'logistics', '품목', 'code:품목코드*|name:품목명*|kind:품목구분*=상품,제품,원재료,부재료|spec:규격|unit:단위|group:품목그룹|inPrice:입고단가#|outPrice:출고단가#|safety:안전재고#|moq:최소발주수량#|lead:납기(일)#|supplier:주거래처@partner|barcode:바코드|lot:LOT관리?|group2:품목그룹2|lotSize:발주 단위#|buyUnit:구매 단위|conv:환산 수(구매 1단위당)#|nrv:예상판매가(NRV)#|alias:검색어', { ...master, st: '사용,단종', qr: true, flow: { 사용: [['단종', '단종']], 단종: [['다시 사용', '사용']] } });
def('warehouse', 'logistics', '창고', 'code:창고코드|name:창고명*|kind:유형=일반,자재,완제품,불량,외주|address:주소|manager:담당자@employee', master);
def('account', 'accounting', '계정과목', 'code:코드*|name:계정과목*|group:분류*=유동자산,재고자산,유형자산,무형자산,유동부채,비유동부채,자본,매출,매출원가,판매관리비,영업외수익,영업외비용,법인세비용', master);
def('employee', 'hr', '직원', 'code:사번*|name:이름*|dept:부서@dept|rank:직위@rank|job:직무|duty:직책|gender:성별=남,여|contractEnd:계약 만료일~|pension:퇴직제도=퇴직금,DB형,DC형|email:이메일|tel:휴대폰|joined:입사일*~|left:퇴사일~|kind:고용형태=정규직,계약직,일용직,사업소득,기타소득|birth:생년월일~|emergency:비상연락처|baseSalary:기본급#|meal:식대(비과세)#|dependents:공제대상 가족 수(본인 포함)#|kids:그중 자녀 수(8세부터 20세)#|taxPct:원천징수 비율(%)=100,80,120|insOut:4대보험 제외=해당 없음,고용보험(대표자),국민연금(60세 이상),국민연금과 고용보험,모두|group:근무제@workgroup|weekHours:주 근로시간(40시간보다 짧을 때)#|address:주소|step:호봉#|bankName:급여 은행|bankNo:급여 계좌', { ...master, st: '재직,휴직,퇴사', secret: ['baseSalary', 'meal', 'birth', 'address', 'dependents', 'kids', 'taxPct', 'emergency', 'step', 'bankName', 'bankNo'], flow: { 재직: [['휴직', '휴직']], 휴직: [['복직', '재직']] } });
def('dept', 'hr', '부서', 'name:부서명*|parent:상위부서@dept|head:부서장@employee|unit:사업부', { ...master, tree: 'parent' });
def('rank', 'hr', '직위', 'name:직위*|order:순서#|allowance:직책수당#', master);
def('project', 'work', '프로젝트', 'name:프로젝트명*|dept:부서@dept|owner:책임자@employee|partner:거래처@partner|start:시작일~|end:종료일~|budget:예산#|progress:진행률(%)#|goal:연결 목표@goal|note:설명!', { ...master, st: '계획,진행,보류,완료', gantt: ['start', 'end'], board: 'status', flow: { 계획: [['시작', '진행']], 진행: [['보류', '보류'], ['완료', '완료']], 보류: [['재개', '진행']] } });
def('dimension', 'system', '사업부·부서·프로젝트', 'kind:구분*=사업부,비용센터,지역|code:코드|name:이름*|manager:책임자@employee', master);

// ── sales ──
def('lead', 'sales', '잠재고객', 'name:회사*|person:담당자|title2:직함|tel:연락처|email:이메일|source:출처=문의,소개,전시회,광고,명함,기타|owner:영업담당@employee|note:메모!', { st: '신규,접촉중,검증됨,전환됨,이탈', board: 'status', flow: { 신규: [['접촉', '접촉중'], ['이탈', '이탈']], 접촉중: [['검증', '검증됨'], ['이탈', '이탈']] }, do: [['영업기회로 전환', 'leadConvert', '접촉중,검증됨']] });
def('opp', 'sales', '영업기회', 'name:기회명*|partner:거래처*@partner|amount:예상금액#|prob:확률(%)#|close:예상수주일~|next:다음 행동|nextDate:다음 행동일~|last:마지막 접촉일~|owner:영업담당@employee|note:메모!', { st: '접촉,상담,제안·견적,협상,계약,사후관리,실패', board: 'status', cal: 'nextDate', anyFlow: true, do: [['견적 만들기', 'oppToQuote', '상담,제안·견적,협상']] });
def('activity', 'sales', '활동 기록', 'date:일자*~|kind:유형*=통화,미팅,방문,메일,메모|name:제목*|partner:거래처@partner|opp:영업기회@opp|result:결과=상담 진행,제안 발송,협상 중,보류,거절|owner:담당@employee|next:다음 할 일|nextDate:기한~|note:내용!|spot:방문 위치 확인', { st: '예정,완료', cal: 'date', flow: { 예정: [['완료', '완료']] } });
const saleLines = 'item:품목*@item|qty:수량*#|price:단가*#|note:비고';
def('quote', 'sales', '견적', 'no:견적번호|date:견적일*~|partner:거래처*@partner|valid:유효기간~|owner:담당@employee|opp:영업기회@opp|vat:부가세=별도,포함,영세|note:비고!', { title: 'no', seq: 'QT', lines: saleLines, st: '작성중,발송,수락,거절,전환됨,지난차수', print: true, flow: { 작성중: [['발송', '발송']], 발송: [['수락', '수락'], ['거절', '거절']] }, do: [['수주로 전환', 'quoteToOrder', '발송,수락'], ['새 차수 만들기', 'quoteRevise', '발송,거절']], lock: '수락,거절,전환됨,지난차수' });
def('order', 'sales', '수주', 'no:수주번호|date:수주일*~|partner:거래처*@partner|due:납기~|warehouse:출고창고@warehouse|shipto:납품처@shipto|owner:담당@employee|project:프로젝트@project|vat:부가세=별도,포함,영세|note:비고!', { title: 'no', seq: 'SO', lines: saleLines, st: '확정,부분출고,출고완료,매출확정,종결,취소', cal: 'due', print: true, flow: { 확정: [['취소', '취소']], 매출확정: [['종결', '종결']] }, do: [['남은 수량 모두 출고', 'orderShip', '확정,부분출고'], ['일부 출고', 'orderShipPart', '확정,부분출고'], ['매출 확정', 'orderInvoice', '출고완료'], ['생산오더 만들기', 'orderToWo', '확정'], ['매출 취소', 'invoiceCancel', '매출확정'], ['반품 입고', 'orderReturn', '부분출고,출고완료'], ['일부 반품', 'orderReturnPart', '부분출고,출고완료,매출확정,종결'], ['남은 수량 종결', 'orderCut', '부분출고']], lock: '부분출고,출고완료,매출확정,종결,취소' });
def('receipt', 'sales', '수금', 'no:수금번호|date:수금일*~|partner:거래처*@partner|amount:금액*#|method:방법*=계좌이체,현금,카드,어음|applied:계산서에 붙인 금액#|note:비고', { title: 'no', seq: 'RC', st: '수금', hook: 'receiptPost', frozen: true, print: true, computed: 'applied', do: [['계산서에 붙이기', 'applyTrade', '수금'], ['오래된 계산서부터 붙이기', 'applyAuto', '수금'], ['붙인 계산서 떼기', 'applyClear', '수금']] });
def('shipto', 'sales', '납품처', 'partner:거래처*@partner|name:납품처*|address:주소*|person:받는 사람|tel:연락처|note:비고', master);
def('sitesale', 'sales', '사이트 매출', 'date:일자*~|site:판매처*|orderNo:주문번호|item:품목@item|qty:수량#|amount:판매금액*#|fee:수수료#|name:메모', { st: '수집,전기됨', do: [['장부에 넣기', 'sitePost', '수집']], lock: '전기됨' });
def('salesplan', 'sales', '판매계획', 'month:월(YYYY-MM)*|owner:담당@employee|item:품목@item|qty:계획수량#|amount:계획금액*#|name:계획명');
def('rebate', 'sales', '판매 장려금', 'name:약정명*|partner:거래처*@partner|from:시작일*~|to:종료일*~|threshold:기준매출*#|rate:적용률(%)*#', { st: '진행중,정산됨,닫힘', flow: { 진행중: [['닫기', '닫힘']] }, do: [['정산', 'rebateSettle', '진행중']], lock: '정산됨' });
def('price', 'logistics', '거래처 단가', 'partner:거래처(비우면 모든 거래처)@partner|item:품목*@item|side:구분*=판매,구매|price:단가*#|min:최소 수량#|from:적용일~|name:비고');

// ── purchase ──
def('preq', 'purchase', '구매요청', 'no:요청번호|date:요청일*~|need:희망납기~|requester:요청자@employee|partner:희망 공급사@partner|reason:사유', { title: 'no', seq: 'PR', lines: saleLines, st: '작성중,제출,발주전환,반려,취소', flow: { 작성중: [['제출', '제출'], ['취소', '취소']], 제출: [['반려', '반려']] }, do: [['발주로 전환', 'preqToPo', '제출']], lock: '발주전환,반려,취소' });
def('rfq', 'purchase', '견적 요청', 'no:요청번호|date:요청일*~|item:품목*@item|qty:수량*#|partner:공급사*@partner|price:회신단가#|lead:회신납기(일)#|name:비고', { title: 'no', seq: 'RQ', st: '요청,회신,채택,탈락', flow: { 요청: [['회신 받음', '회신']], 회신: [['탈락', '탈락']] }, do: [['채택 → 발주', 'rfqToPo', '회신']] });
def('po', 'purchase', '발주', 'no:발주번호|date:발주일*~|partner:거래처*@partner|due:납기~|warehouse:입고창고@warehouse|currency:통화=KRW,USD,JPY,EUR,CNY|rate:환율#|vat:부가세=별도,포함,영세|docNo:품의 문서번호|note:비고!', { title: 'no', seq: 'PO', auto: 'poFx', lines: saleLines, st: '작성중,발주확정,부분입고,입고완료,종결,취소', print: true, flow: { 작성중: [['발주 확정', '발주확정'], ['취소', '취소']], 발주확정: [['발주 취소', '취소']], 부분입고: [['잔량 종결', '종결']], 입고완료: [['종결', '종결']] }, do: [['입고검수 만들기', 'poReceive', '발주확정,부분입고']], lock: '발주확정,부분입고,입고완료,종결,취소' });
def('grn', 'purchase', '입고검수', 'no:검수번호|date:검수일*~|po:발주*@po|partner:거래처@partner|warehouse:창고*@warehouse|inspector:검수자@employee|extra:부대비용#', { title: 'no', seq: 'GR', lines: 'item:품목*@item|qty:합격수량*#|bad:불합격#|price:단가#|lot:LOT|expiry:유통기한~', st: '작성중,확정,취소', flow: { 작성중: [['취소', '취소']] }, do: [['검수 확정(재고 반영)', 'grnConfirm', '작성중'], ['입고 후 반품', 'grnReturn', '확정']], print: true, lock: '확정,취소' });
def('pinv', 'purchase', '매입계산서', 'no:번호|date:발행일*~|partner:공급자*@partner|po:발주@po|supply:공급가액*#|tax:세액#|ntsNo:승인번호|account:비용계정(발주 없을 때)@account|note:비고', { title: 'no', seq: 'PI', st: '미매칭,매칭,차이,전기됨', tools: [['발주와 자동 매칭', 'pinvMatch']], do: [['3-way 매칭', 'match3', '미매칭,차이'], ['장부에 넣기', 'pinvPost', '미매칭,매칭']], lock: '전기됨' });
def('payment', 'purchase', '지급', 'no:지급번호|date:지급일*~|partner:거래처*@partner|amount:지급액*#|method:방법*=계좌이체,현금,카드,어음|applied:계산서에 붙인 금액#|note:비고', { title: 'no', seq: 'PY', st: '지급', hook: 'paymentPost', frozen: true, computed: 'applied', do: [['계산서에 붙이기', 'applyTrade', '지급'], ['오래된 계산서부터 붙이기', 'applyAuto', '지급'], ['붙인 계산서 떼기', 'applyClear', '지급']] });
def('preturn', 'purchase', '반품', 'no:반품번호|date:반품일*~|partner:거래처*@partner|warehouse:창고*@warehouse|reason:사유|vat:부가세=별도,영세', { title: 'no', seq: 'RT', lines: saleLines, st: '작성중,확정', do: [['반품 확정', 'preturnConfirm', '작성중']], lock: '확정' });
def('customs', 'purchase', '수입 통관', 'no:신고번호*|date:신고일*~|po:발주@po|partner:수출자@partner|bl:B/L 번호|currency:통화=USD,JPY,EUR,CNY|amount:과세가격(원)#|duty:관세#|vatAmt:수입부가세#|fee:통관수수료#|paid:납부일~', { title: 'no', st: '신고,수리,정산', do: [['관세 전표', 'customsPost', '수리']], flow: { 신고: [['수리', '수리']] }, lock: '정산' });

// ── production ──
def('bom', 'production', 'BOM·공정', 'item:완제품*@item|name:BOM 이름*|base:기준수량*#|routing:공정 순서(쉼표 구분)|center:작업장@workcenter|st2:표준시간(분/개)#', { lines: 'item:자재*@item|qty:소요량*#|loss:로스율(%)#', st: '사용,중지', flow: { 사용: [['중지', '중지']], 중지: [['사용', '사용']] } });
def('workcenter', 'production', '작업장', 'code:코드|name:작업장*|capacity:일 가동시간(시간)#|rate:시간당 가공비#|manager:책임자@employee', master);
def('equipment', 'production', '설비', 'code:설비번호|name:설비명*|center:작업장@workcenter|maker:제조사|installed:설치일~|cycle:점검주기(일)#|lastCheck:최근 점검일~|manager:담당자@employee', { ...master, qr: true, st: '가동,정지,수리,폐기', flow: { 가동: [['정지', '정지'], ['수리', '수리']], 정지: [['가동', '가동']], 수리: [['가동', '가동']] } });
def('mold', 'production', '금형·지그', 'code:번호|name:이름*|kind:구분=금형,지그,검사구|item:대상 품목@item|life:보증 타수#|shots:누적 타수#|cavity:캐비티#|cycle:점검 주기(타수)#|checked:최근 점검 타수#|place:보관 위치', { qr: true, st: '사용,수리,폐기', flow: { 사용: [['수리', '수리'], ['폐기', '폐기']], 수리: [['사용', '사용']] } });
def('wo', 'production', '생산오더', 'no:오더번호|date:지시일*~|item:완제품*@item|qty:수량*#|done:완료수량#|bad:불량수량#|due:납기~|center:작업장@workcenter|order:수주@order|matWh:자재창고@warehouse|fgWh:완제품창고@warehouse|note:비고', { title: 'no', seq: 'WO', print: true, qr: true, st: '계획,착수,완료,중단', gantt: ['date', 'due'], cal: 'due', board: 'status', noDrag: true, flow: { 계획: [['중단', '중단']] }, do: [['착수(자재 투입)', 'woStart', '계획'], ['완료(제품 입고)', 'woFinish', '착수']], lock: '착수,완료,중단' });
def('worklog', 'production', '현장 실적', 'date:일자*~|wo:생산오더*@wo|process:공정|worker:작업자@employee|equipment:설비@equipment|good:양품*#|bad:불량#|minutes:작업시간(분)#|down:비가동(분)#|name:메모', { cal: 'date' });
def('downtime', 'production', '설비 비가동', 'date:일자*~|equipment:설비*@equipment|reason:사유*=고장,자재 대기,품종 교체,청소·점검,작업자 부재,기타|minutes:시간(분)*#|name:메모', { cal: 'date' });
def('subcon', 'production', '외주가공', 'no:번호|date:의뢰일*~|partner:외주처*@partner|item:품목*@item|qty:수량*#|price:가공단가#|due:납기~|wo:생산오더@wo|matCost:사급 자재 금액#', { title: 'no', seq: 'SC', st: '의뢰,입고,정산', flow: { 의뢰: [['입고', '입고']] }, do: [['정산 전표', 'subconPost', '입고']], lock: '정산' });
def('qc', 'production', '품질검사', 'no:검사번호|date:검사일*~|kind:구분*=수입검사,공정검사,출하검사|item:품목*@item|lot:LOT|qty:검사수량*#|bad:불합격#|code:불량코드=외관,치수,기능,포장,기타|dispose:처분=재작업,특채,격리,폐기,반품|inspector:검사자@employee|ref:전표·오더 번호', { title: 'no', seq: 'QC', lines: 'name:검사 항목*|spec:기준|value:측정값|ok:결과=적합,부적합', print: true, st: '합격,불합격', do: [['시정조치 발행', 'qcToCar', '불합격']], auto: 'qcJudge' });
def('car', 'production', '시정조치', 'no:번호|date:발행일*~|name:문제*|qc:관련 검사@qc|item:품목@item|lot:LOT|cause:원인!|action:조치!|prevent:재발 방지 대책!|owner:담당@employee|due:기한~', { seq: 'CA', st: '발행,조치중,효과확인,종결', board: 'status', flow: { 발행: [['조치 시작', '조치중']], 조치중: [['효과 확인', '효과확인']], 효과확인: [['종결', '종결']] } });
def('ncode', 'production', '불량코드', 'code:코드*|name:불량명*|kind:분류', master);

// ── logistics ──
def('move', 'logistics', '입출고 전표', 'no:전표번호|date:일자*~|kind:구분*=입고,출고,이동,조정|warehouse:창고*@warehouse|toWarehouse:받는 창고(이동)@warehouse|item:품목*@item|qty:수량(조정은 ±)*#|price:단가#|partner:거래처@partner|lot:LOT|expiry:유통기한~|dept:부서@dept|unitDim:사업부@dimension|project:프로젝트@project|ref:원천|note:비고', { title: 'no', seq: 'MV', hook: 'movePost', frozen: true, st: '정상' });
def('outreq', 'logistics', '출고 요청', 'no:요청번호|date:요청일*~|partner:거래처*@partner|warehouse:창고*@warehouse|shipto:납품처@shipto|due:출고 예정일~|address:배송지|carrier:택배사|tracking:송장번호|note:비고', { title: 'no', seq: 'OR', lines: saleLines, st: '승인대기,승인,출고완료,반려', flow: { 승인대기: [['승인', '승인'], ['반려', '반려']] }, do: [['출고 처리', 'outreqShip', '승인']], lock: '출고완료,반려' });
def('inreq', 'logistics', '입고 요청', 'no:요청번호|date:요청일*~|partner:거래처@partner|warehouse:창고*@warehouse|note:비고', { title: 'no', seq: 'IR', lines: saleLines, st: '승인대기,승인,입고완료,반려', flow: { 승인대기: [['승인', '승인'], ['반려', '반려']] }, do: [['입고 처리', 'inreqReceive', '승인']], lock: '입고완료,반려' });
def('count', 'logistics', '재고 실사', 'no:실사번호|date:실사일*~|warehouse:창고*@warehouse|name:제목*', { seq: 'ST', lines: 'item:품목*@item|counted:실사수량*#|note:비고', st: '진행중,확정', do: [['장부 수량 불러오기', 'countLoad', '진행중'], ['차이 확정(조정 전표)', 'countConfirm', '진행중']], lock: '확정' });
def('bin', 'logistics', '보관 위치', 'warehouse:창고*@warehouse|code:위치 코드*|name:위치 이름*|item:주로 두는 품목@item|note:비고', { ...master, qr: true });
def('picklist', 'logistics', '선택 리스트', 'name:리스트명*|values:값(쉼표 구분)*!', master);
def('customfield', 'logistics', '사용자 정의 필드', 'entity:대상*=item,partner,order,po,employee,quote,opp,rcontract,asset,wo|name:필드명*|kind:형식=문자,숫자,날짜,예·아니오,선택|options:선택지(쉼표 구분)|required:필수?|def:기본값|order:순서#', { ...master, admin: true });

// ── rental ──
def('rasset', 'rental', '렌탈 자산', 'serial:시리얼*|name:자산명*|item:품목@item|acquired:취득일~|cost:취득가#|life:내용연수(월)#|place:위치|assetNo:고정자산 번호', { qr: true, st: '가용,렌탈중,수리,폐기', computed: 'assetNo', do: [['고정자산으로 올리기', 'rassetToAsset', '가용,렌탈중,수리']], flow: { 가용: [['수리', '수리'], ['폐기', '폐기']], 수리: [['수리 완료', '가용']] } });
def('rplan', 'rental', '요금제', 'name:요금제*|item:품목@item|monthly:월 요금*#|deposit:보증금#|months:약정(개월)#|kind:유형=월정액,일할,약정형', master);
def('rcontract', 'rental', '렌탈 계약', 'no:계약번호|partner:거래처*@partner|asset:자산*@rasset|plan:요금제@rplan|start:시작일*~|end:종료일*~|monthly:월 렌탈료*#|deposit:보증금#|billDay:청구일#|auto:자동 갱신?|returned:회수일~', { title: 'no', seq: 'RN', st: '대기,렌탈중,종료,취소', gantt: ['start', 'end'], flow: { 대기: [['취소', '취소']] }, do: [['출고', 'rentOut', '대기'], ['회수', 'rentReturn', '렌탈중'], ['갱신', 'rentRenew', '렌탈중'], ['중도해지 위약금 청구', 'rentPenalty', '렌탈중,종료']], lock: '종료,취소' });
def('rbill', 'rental', '렌탈 청구', 'no:청구번호|month:귀속월*|contract:계약*@rcontract|partner:거래처@partner|days:이용일수#|amount:청구액*#', { title: 'no', seq: 'RB', st: '청구,수납,취소', ro: true, do: [['수납', 'rbillPaid', '청구']] });
def('rdeposit', 'rental', '보증금', 'date:일자*~|contract:계약*@rcontract|kind:구분*=수취,반환|amount:금액*#|name:비고', { hook: 'depositPost', frozen: true, st: '전기됨' });
def('rmaint', 'rental', '정비 오더', 'no:번호|date:접수일*~|asset:자산*@rasset|name:증상*|kind:유형=수리,정기점검,회수점검|priority:우선순위=낮음,보통,높음,긴급|plan:예정일~|next:다음 점검일~|vendor:정비업체@partner|cost:비용#', { seq: 'RM', st: '접수,진행,완료', board: 'status', flow: { 접수: [['시작', '진행']], 진행: [['완료', '완료']] } });

// ── accounting ──
def('journal', 'accounting', '전표', 'no:전표번호|date:전표일자*~|kind:구분=일반,매입매출,결산,자동,역분개,기초|note:적요|source:원천', { title: 'no', lines: 'account:계정과목*@account|debit:차변#|credit:대변#|partner:거래처@partner|dept:부서@dept|project:프로젝트@project|memo:적요', st: '임시,확정,역분개됨', do: [['확정', 'journalConfirm', '임시'], ['역분개', 'journalReverse', '확정']], lock: '확정,역분개됨' });
def('trade', 'accounting', '매입매출전표', 'no:번호|date:일자*~|side:구분*=매출,매입|vatType:유형*=과세,영세,면세,카드과세,현금영수증|partner:거래처*@partner|name:품명*|supply:공급가액*#|tax:세액#|account:상대계정@account|pay:결제*=외상,예금,현금|eTax:전자여부=전자,종이|ntsNo:승인번호|eState:계산서 발행|eError:발행 오류|source:원천|paid:수금·지급된 금액#', { seq: 'TX', hook: 'tradePost', frozen: true, filled: ['eState', 'eError'], do: [['세금계산서 발행', 'etaxSend', '전기됨'], ['발행 취소', 'etaxCancel', '전기됨']], st: '전기됨', computed: 'paid' });
def('journaltpl', 'accounting', '전표 템플릿', 'name:템플릿 이름*|note:적요', { lines: 'account:계정과목*@account|debit:차변#|credit:대변#|partner:거래처@partner|dept:부서@dept|memo:적요' });
def('bankacct', 'accounting', '금융계좌', 'name:계좌별칭*|bank:은행*|number:계좌번호|currency:통화=KRW,USD,JPY,EUR|opening:개시잔액#', master);
def('card', 'accounting', '카드', 'name:카드 별칭*|company:카드사*|number:끝 4자리|holder:사용자@employee|limit:한도#', master);
def('stmt', 'accounting', '수집 명세', 'date:일자*~|source:출처*=은행,카드,홈택스|bank:계좌@bankacct|card:카드@card|name:적요*|partner:거래처@partner|in:입금#|out:출금#|account:계정과목@account|note:메모', { st: '미반영,회계반영,제외', do: [['장부에 반영', 'stmtPost', '미반영']], flow: { 미반영: [['제외', '제외']], 제외: [['되돌리기', '미반영']] }, lock: '회계반영' });
def('rule', 'accounting', '자동분개 규칙', 'keyword:적요에 포함*|name:규칙명*|side:방향=입금,출금,모두|account:계정과목*@account|partner:거래처@partner|auto:자동 확정?', master);
def('recurring', 'accounting', '반복전표', 'name:이름*|day:매월 일자*#|debit:차변 계정*@account|credit:대변 계정*@account|amount:금액*#|partner:거래처@partner|note:적요|last:마지막 생성월', { st: '사용,중지', flow: { 사용: [['중지', '중지']], 중지: [['사용', '사용']] }, do: [['이번 달 전표 만들기', 'recurRun', '사용']] });
def('corp', 'accounting', '법인구조', 'name:사업자명*|bizno:사업자번호|kind:유형=본점,지점,종속회사,관계회사|country:국가|currency:기능통화=KRW,USD,JPY,EUR|share:지분율(%)#|assets:자산총계#|liab:부채총계#|sales:매출#|profit:당기순이익#', master);
def('elim', 'accounting', '내부거래 제거', 'year:연도*#|kind:구분*=매출·매입,채권·채무,투자·자본,미실현이익,배당금|name:내용*|corp:상대 회사@corp|amount:금액*#', { tools: [['장부에서 찾기', 'elimFind']] });
def('budget', 'accounting', '예산', 'year:연도*#|account:계정과목*@account|dept:부서@dept|amount:연간예산*#|season:월별 비율(12개, 쉼표 구분. 비우면 균등)|name:비고');
def('note', 'accounting', '어음', 'no:어음번호*|kind:구분*=받을어음,지급어음|partner:거래처*@partner|issue:발행일~|due:만기일*~|amount:금액*#|bank:은행', { title: 'no', cal: 'due', st: '보유,결제,부도', flow: { 보유: [['부도', '부도']], 부도: [['부도 취소', '보유']] }, do: [['만기 결제', 'noteSettle', '보유']], lock: '결제' });
def('deposit', 'accounting', '예적금', 'name:상품명*|bank:은행|kind:구분=정기예금,적금,퇴직연금|amount:금액*#|rate:금리(%)#|start:가입일~|due:만기일~', { st: '유지,만기,해지', flow: { 유지: [['만기', '만기'], ['해지', '해지']] } });
def('fixedcost', 'accounting', '고정비', 'name:항목*|partner:지급처@partner|account:계정과목@account|amount:월 금액*#|day:지급일#|owner:담당자@employee|end:종료일~', { st: '사용,종료', flow: { 사용: [['종료', '종료']] } });
def('transfer', 'accounting', '이체', 'date:이체예정일*~|name:내용*|partner:받는 곳@partner|bank:출금계좌@bankacct|toBank:입금은행|toNumber:입금계좌|toHolder:예금주|account:차변 계정*@account|amount:금액*#', { st: '대기,승인,이체완료,취소', do: [['이체 승인', 'transferApprove', '대기'], ['이체 완료 기록', 'transferDone', '승인']], flow: { 대기: [['취소', '취소']], 승인: [['승인 취소', '대기']] }, lock: '승인,이체완료,취소' });
def('prepaid', 'accounting', '기간비용', 'name:내용*|account:비용계정*@account|start:시작월(YYYY-MM)*|months:개월수*#|amount:총액*#', { st: '안분중,완료', lock: '완료' });
def('fxrate', 'accounting', '환율', 'date:일자*~|currency:통화*=USD,JPY,EUR,CNY|rate:1단위당 원화*#|name:출처', { title: 'currency', cal: 'date' });
def('fxitem', 'accounting', '외화 잔액', 'name:내용*|kind:구분*=외화자산,외화부채|currency:통화*=USD,JPY,EUR,CNY|amount:외화금액*#|bookRate:장부환율*#|closeRate:기말환율#', { auto: 'fxFill', do: [['평가 전표', 'fxPost', '미평가']], st: '미평가,평가완료', lock: '평가완료' });
def('taxfile', 'accounting', '신고내역', 'name:신고서*|kind:세목*=부가세,원천세,지급명세서,법인세,소득세,지방세|period:귀속*|due:기한~|amount:납부세액#|filed:접수일~|receiptNo:접수번호', { cal: 'due', st: '준비,확정,접수,납부', flow: { 준비: [['확정', '확정']], 확정: [['접수 기록', '접수'], ['확정 해제', '준비']], 접수: [['납부 기록', '납부']] } });
def('taxreq', 'accounting', '사무소 자료 요청', 'name:요청 자료*|client:수임처|due:기한~|owner:담당@employee|file:첨부&|note:내용!|answer:답변!', { st: '요청,제출,확인', flow: { 요청: [['제출', '제출']], 제출: [['확인', '확인'], ['다시 요청', '요청']] } });
def('client', 'accounting', '수임처', 'name:회사명*|bizno:사업자번호|kind:과세유형=법인,일반과세,간이과세,면세|manager:담당@employee|fee:월 기장료#|billDay:청구일#|note:메모', { st: '수임,해지', flow: { 수임: [['해지', '해지']] } });
def('cashrcpt', 'accounting', '현금영수증', 'date:일자*~|side:구분*=매출,매입|partner:거래처@partner|identity:식별번호(끝 4자리)|name:내용*|supply:공급가액*#|tax:세액#|approval:승인번호', { st: '발급,취소', flow: { 발급: [['취소', '취소']] } });
def('extledger', 'accounting', '외부장부 대사', 'month:월(YYYY-MM)*|account:계정과목*@account|amount:외부장부 잔액*#|name:출처*|cause:차이 원인=시점차,미반영,오분류,반올림,기타|memo:메모');
def('fsnote', 'accounting', '주석', 'order:번호#|name:제목*|body:내용*!');

// ── hr ──
def('recruit', 'hr', '채용', 'name:지원자*|position:지원 직무*|tel:연락처|email:이메일|source:경로|date:지원일~|interview:면접일~|score:평가점수#|note:메모!', { board: 'status', cal: 'interview', st: '지원,서류통과,면접,합격,입사,불합격', anyFlow: true, do: [['직원으로 등록', 'recruitHire', '합격']] });
def('contract', 'hr', '근로계약서', 'employee:직원*@employee|kind:계약 종류=근로계약서,업무위탁 계약서|name:계약명*|start:시작일*~|end:종료일~|place:근무장소*|job:업무내용*|hours:소정근로시간*|holiday:휴일*|salary:월 임금*#|payday:임금지급일*|leave:연차유급휴가*|signature:서명', { st: '작성중,서명요청,서명완료', print: true, flow: { 작성중: [['서명 요청', '서명요청']] }, do: [['서명', 'contractSign', '서명요청']], lock: '서명요청,서명완료', own: 'employee' });
def('profilereq', 'hr', '수정 확인신청', 'employee:직원*@employee|field:항목*=tel,address,emergency,email|value:새 값*|name:사유', { st: '대기,반영,반려', flow: { 대기: [['반려', '반려']] }, do: [['승인·반영', 'profileApply', '대기']], own: 'employee' });
def('empinfo', 'hr', '인사 상세기록', 'employee:직원*@employee|kind:구분*=가족,학력,경력,자격,어학,상벌|name:이름·학교·회사·자격*|detail:관계·전공·직위·점수|from:시작·생년월일·취득일~|to:종료·만료일~|note:비고', { st: '확인전,확인', flow: { 확인전: [['확인', '확인']], 확인: [['되돌리기', '확인전']] }, own: 'employee', sensitive: true });
def('cert', 'hr', '증명서', 'no:발급번호|employee:직원*@employee|kind:종류*=재직증명서,경력증명서,퇴직증명서,급여확인서|purpose:용도*|date:신청일*~', { title: 'no', seq: 'CT', st: '신청,발급,반려', print: true, flow: { 신청: [['발급', '발급'], ['반려', '반려']] }, own: 'employee', lock: '발급,반려' });
def('training', 'hr', '법정 의무교육', 'name:교육명*=산업안전보건 정기교육,산업안전보건 채용 시 교육,산업안전보건교육,성희롱 예방교육,개인정보 보호교육,직장 내 장애인 인식개선,퇴직연금 교육|employee:직원*@employee|due:기한~|done:이수일~|hours:시간#|method:방법=집합,온라인,현장|org:기관·강사', { tools: [['올해 대상 만들기', 'trainMake']], st: '미이수,이수', flow: { 미이수: [['이수 처리', '이수']] }, own: 'employee' });
def('order2', 'hr', '인사발령', 'date:발령일*~|employee:직원*@employee|kind:구분*=입사,승진,전보,휴직,복직,퇴사|dept:새 부서@dept|rank:새 직위@rank|name:사유', { do: [['발령 적용', 'hrOrderApply', '예정']], st: '예정,적용', lock: '적용' });
def('attend', 'hr', '근태', 'date:일자*~|employee:직원*@employee|in:출근^|out:퇴근^|kind:구분=정상,지각,조퇴,결근,재택,외근,휴가|note:비고', { cal: 'date', own: 'employee', ownRead: true, auto: 'attendCheck' });
def('attfix', 'hr', '근태 정정 요청', 'date:대상일*~|employee:직원*@employee|in:출근^|out:퇴근^|name:사유*', { st: '대기,승인,반려,취소', flow: { 대기: [['반려', '반려'], ['취소', '취소']] }, do: [['승인·반영', 'attfixApply', '대기']], own: 'employee' });
def('leave', 'hr', '휴가', 'employee:직원*@employee|kind:종류*=연차,오전반차,오후반차,병가,경조,대체휴가,무급|from:시작일*~|to:종료일*~|days:일수*#|name:사유', { cal: 'from', gantt: ['from', 'to'], st: '신청,승인,반려,취소', flow: { 신청: [['승인', '승인'], ['반려', '반려'], ['취소', '취소']] }, own: 'employee' });
def('workgroup', 'hr', '근무제', 'name:근무제*|kind:유형=고정,시차,선택,탄력,교대|in:출근^|out:퇴근^|rest:휴게(분)#|grace:지각 유예(분)#', master);
def('punchsite', 'hr', '출퇴근 장소', 'name:장소 이름*|lat:위도*|lng:경도*|radius:반경(m)*#', { ...master, auto: 'siteCheck' });
def('holiday', 'hr', '공휴일·회사 휴일', 'date:날짜*~|end:마지막 날(하루면 비우기)~|name:이름*|kind:구분=쉬는 날,정상 근무|note:메모', { cal: 'date', none: '법정 공휴일은 이미 들어 있습니다. 임시공휴일과 창립기념일처럼 더 쉬는 날이나, 공휴일인데 일하는 날만 넣으세요' });
def('compday', 'hr', '대체휴가 발생', 'date:근무한 날*~|employee:직원*@employee|hours:근무 시간*#|days:받을 휴가(일)*#|name:사유*', { cal: 'date', st: '신청,승인,반려,취소', flow: { 신청: [['승인', '승인'], ['반려', '반려'], ['취소', '취소']] }, own: 'employee' });
def('punchdev', 'hr', '출퇴근 폰', 'employee:직원*@employee|name:기기명*|model:기종|requested:신청일~', { st: '대기,승인,해지', flow: { 대기: [['승인', '승인']], 승인: [['해지', '해지']] }, own: 'employee' });
def('attdevice', 'hr', '근태기기', 'name:기기명*|kind:방식=지문,카드,얼굴,QR,파일 업로드|place:설치 위치|serial:시리얼|lastSync:최근 수신', master);
def('payslip', 'hr', '급여명세', 'month:귀속월*|employee:직원*@employee|base:기본급#|absent:뺀 날(결근·무급)#|allow:수당#|overtime:연장·야간·휴일수당#|meal:식대#|gross:지급합계#|np:국민연금#|hi:건강보험#|ltc:장기요양#|ei:고용보험#|tax:소득세#|ltax:지방소득세#|deduct:공제합계#|net:실지급액#', { title: 'month', st: '작성중,확정,지급완료', print: true, flow: {}, own: 'employee', ownRead: true, sensitive: true });
def('paystep', 'hr', '호봉표', 'year:연도*#|rank:직위*@rank|step:호봉*#|base:기본급*#|name:메모', { title: 'year', sensitive: true, tools: [['지난해 표 복사', 'stepCopy'], ['직원 기본급에 적용', 'stepApply']] });
def('payitem', 'hr', '급여항목', 'name:항목*|kind:구분*=수당,공제|taxable:과세?|amount:기본금액#|employee:적용 직원(비우면 전체)@employee', { ...master, sensitive: true });
def('rateset', 'hr', '4대보험 요율', 'year:연도*#|np:국민연금 근로자(%)*#|hi:건강보험 근로자(%)*#|ltc:장기요양(건강보험료의 %)*#|ei:고용보험 근로자(%)*#|eiCo:고용안정 사업주(%)#|wc:산재(%)#|npMax:국민연금 상한 소득월액#|npMin:국민연금 하한 소득월액#|name:근거', { title: 'year' });
def('minwage', 'hr', '최저임금', 'year:연도*#|hourly:시급*#|name:근거', { title: 'year' });
def('otherpay', 'hr', '일용·사업·기타소득', 'date:지급일*~|name:성명*|kind:소득구분*=일용,사업소득,기타소득|days:근무일수#|amount:지급액*#|tax:소득세#|ltax:지방소득세#|ei:고용보험#|net:실지급액#', { st: '작성중,지급', flow: { 작성중: [['지급', '지급']] }, auto: 'otherTax', sensitive: true });
def('inotice', 'hr', '4대보험 고지', 'month:귀속월*|kind:보험*=국민연금,건강보험,고용보험,산재보험|amount:고지액*#|name:비고', { st: '확인전,확정,납부', lock: '납부', flow: { 확인전: [['확정', '확정']] }, do: [['납부 전표', 'inoticePay', '확정']] });
def('insreport', 'hr', '4대보험 신고', 'date:사유발생일*~|employee:직원*@employee|kind:구분*=취득,상실,보수총액,휴직,복직,피부양자|due:기한~|amount:보수월액#|name:비고', { st: '작성,접수,완료', cal: 'due', tools: [['발령에서 만들기', 'insFromOrders']], flow: { 작성: [['접수 기록', '접수']], 접수: [['완료', '완료']] } });
def('yearend', 'hr', '연말정산', 'year:귀속연도*#|employee:직원*@employee|gross:총급여*#|paid:기납부세액*#|dependents:부양가족수#|insurance:보험료공제#|card:카드 사용액#|medical:의료비#|education:교육비#|donation:기부금#|pension:연금저축#|irp:퇴직연금(IRP)#|children:공제대상 자녀 수(8세 이상)#|birth:올해 낳거나 입양한 자녀(몇째)#|rent:월세액#|calc:결정세액#|refund:환급(-)/추징(+)#', { title: 'year', auto: 'yearendCalc', st: '작성중,확정', flow: { 작성중: [['확정', '확정']] }, own: 'employee', sensitive: true });
def('dcledger', 'hr', '퇴직연금 DC 원장', 'date:납입일*~|employee:직원*@employee|amount:부담금*#|provider:사업자|name:비고', { sensitive: true, auto: 'dcFill' });
def('severance', 'hr', '퇴직정산', 'employee:직원*@employee|leaveDate:퇴직일*~|wage3:직전 3개월 임금총액(비우면 급여대장에서)#|bonus:연간 상여금#|annual:연차수당#|ordinary:1일 통상임금(비우면 월급에서)#|exclDays:평균임금 제외기간(일)#|exclPay:제외기간 지급임금#|nontax:비과세 퇴직소득#|deferred:이연퇴직소득(IRP)#|reason:퇴직 사유=자진 퇴사,계약 만료,권고사직,해고,정년|days:재직일수#|avg:1일 평균임금#|amount:퇴직금#|tax:퇴직소득세(어림)#|notice:해고예고수당 참고액#|name:비고', { auto: 'severanceCalc', st: '계산,확정', do: [['확정 전표', 'severancePost', '계산']], lock: '확정', sensitive: true });
def('alloc', 'hr', '인건비 배부', 'month:월(YYYY-MM)*|employee:직원*@employee|project:프로젝트*@project|percent:배부율(%)*#|name:비고', { st: '대기,승인', flow: { 대기: [['승인', '승인']] } });

// ── general affairs ──
def('asset', 'ga', '고정자산', 'no:자산번호|name:자산명*|kind:분류*=건물,차량운반구,기계장치,비품,소프트웨어|dept:사용부서@dept|user:사용자@employee|date:취득일*~|cost:취득가액*#|salvage:잔존가액#|life:내용연수(월)*#|method:상각=정액법,정률법|place:위치|last:마지막 상각월', { seq: 'FA', qr: true, st: '사용중,유휴,처분,폐기', flow: { 사용중: [['유휴', '유휴']], 유휴: [['사용', '사용중']] }, do: [['처분(매각)', 'assetDispose', '사용중,유휴'], ['폐기', 'assetScrap', '사용중,유휴']], lock: '처분,폐기' });
def('vehicle', 'ga', '차량', 'name:차량번호*|model:차종|own:보유 형태=자차,리스,렌트|leaseEnd:리스 만기~|asset:연결 자산@asset|driver:주 운전자@employee|insurance:보험 만기~|inspect:정기검사 만기~|mileage:주행거리(km)#|kind:비용 구분=업무용 승용차,그 밖의 차량|yearCost:연간 감가상각비·리스료#|only:업무전용자동차보험 가입?', { st: '운행,정비,매각', flow: { 운행: [['정비', '정비'], ['매각', '매각']], 정비: [['운행', '운행']] } });
def('drive', 'ga', '차량 운행일지', 'date:일자*~|vehicle:차량*@vehicle|driver:운전자@employee|purpose:목적*=출퇴근,업무,비업무|name:행선지·용무*|km:주행거리(km)*#|cost:유류비·통행료 등#', { cal: 'date' });
def('property', 'ga', '부동산 임대차', 'name:물건명*|kind:구분=임차,임대,자가|partner:상대방@partner|address:주소|asset:연결 자산@asset|deposit:보증금#|monthly:월세#|start:시작일~|end:만기일~', {});
def('supply', 'ga', '소모품 수불', 'date:일자*~|name:품목*|kind:구분*=입고,불출|qty:수량*#|price:단가#|dept:부서@dept|user:사용자@employee');
def('assetcheck', 'ga', '재물조사', 'no:조사번호|date:조사일*~|name:제목*|place:장소(비우면 전체)', { seq: 'AC', lines: 'asset:자산*@asset|found:확인=있음,위치 다름,파손,없음|place:실제 위치|note:비고', st: '진행중,확정', do: [['조사할 자산 불러오기', 'checkLoad', '진행중'], ['조사 확정', 'checkDone', '진행중']], lock: '확정' });
def('gacontract', 'ga', '계약', 'name:계약명*|kind:유형=유지보수,용역,임대차,차량 리스·렌트,구독·SaaS,구매,판매,NDA,기타|partner:상대방@partner|start:시작일~|end:만기일~|amount:금액#|cycle:주기=월,연,일시|file:계약서&|note:메모!', { st: '유효,해지,만료', flow: { 유효: [['해지', '해지']] }, do: [['1년 갱신', 'contractRenew', '유효'], ['고정비로 등록', 'contractToFixed', '유효']] });
def('insurance', 'ga', '보험', 'name:보험명*|company:보험사|policy:증권번호|start:시작일~|end:만기일~|premium:보험료#|cover:보장내용');
def('seal', 'ga', '인감·직인 사용', 'date:사용일*~|seal:인장*=법인인감,사용인감,직인|name:용도*|to:제출처|partner:상대방@partner|handover:전달 방법=내부 보관,방문,우편,전자|user:사용자@employee|copies:부수#', { st: '신청,승인,반려', flow: { 신청: [['승인', '승인'], ['반려', '반려']] } });
def('license', 'ga', '인증·증명', 'name:인증명*|kind:종류=인증서,라이선스,도메인,소프트웨어,제증명|holder:보유자@employee|seats:좌석 수#|issuer:발급기관|no:번호|date:취득일~|end:만료일~|file:파일&');
def('ip', 'ga', '지식재산권', 'name:명칭*|kind:구분*=특허,실용신안,디자인,상표,저작권|no:출원·등록번호|date:출원일~|end:존속기간 만료~|feeDue:다음 연차료 기한~|holder:권리자', { st: '출원,등록,소멸', flow: { 출원: [['등록', '등록']], 등록: [['소멸', '소멸']] } });
def('utility', 'ga', '공과금', 'month:월(YYYY-MM)*|kind:구분*=전기,수도,가스,관리비,인터넷|name:장소*|usage:사용량#|amount:금액*#', { st: '미납,납부', flow: { 미납: [['납부', '납부']] } });
def('facility', 'ga', '점검·유지보수', 'date:점검일*~|name:시설*|kind:구분=정기점검,소방,전기,승강기,수리|vendor:업체@partner|next:다음 점검일~|cost:비용#|result:결과!', { cal: 'next', st: '예정,완료', flow: { 예정: [['완료', '완료']] } });
def('telecom', 'ga', '통신회선', 'name:회선·번호*|kind:구분=휴대폰,인터넷,전화,IoT|company:통신사|user:사용자@employee|fee:월 요금#|end:약정 만료~');
def('visit', 'ga', '출입·방문', 'date:방문일*~|name:방문자*|kind:종류=방문,출입카드,차량 등록|card:카드 번호|company:소속|host:담당자@employee|in:입실^|out:퇴실^|purpose:목적|car:차량번호', { st: '예정,입실,퇴실', flow: { 예정: [['입실', '입실']], 입실: [['퇴실', '퇴실']] } });
def('parcel', 'ga', '택배·우편', 'date:일자*~|kind:구분*=수신,발신|name:내용*|mail:종류=택배,등기,일반우편,퀵|user:받는 사람@employee|carrier:운송사|tracking:송장번호', { st: '접수,수령', flow: { 접수: [['수령', '수령']] } });
def('welfare', 'ga', '경조사비', 'date:일자*~|employee:직원@employee|kind:구분*=결혼,출산,부고,칠순,돌,기타|name:내용*|rel:관계=본인,배우자,부모,자녀,조부모,형제자매|wreath:화환?|amount:금액*#', { st: '신청,지급', do: [['지급 전표', 'welfarePay', '신청']], lock: '지급' });
def('shareholder', 'ga', '주주', 'name:주주명*|kind:구분=개인,법인|shares:주식수*#|par:액면가#|stock:주식 종류=보통주,우선주|email:이메일|eNotice:전자 통지 동의?|date:취득일~|note:비고');
def('meeting', 'ga', '주총·이사회', 'date:일자*~|kind:구분*=정기주총,임시주총,이사회|name:안건*|place:장소|notice:소집 통지일~|keep:의사록 비치=미비치,본점 비치,본점 원본·지점 등본|attend:출석 주식수·인원|result:의결 결과!|file:의사록&', { cal: 'date', st: '소집,개최,의사록완료', flow: { 소집: [['개최', '개최']], 개최: [['의사록 완료', '의사록완료']] } });

// ── approval ──
def('form', 'approval', '결재 양식', 'name:양식명*|effect:승인 후 처리=없음,휴가 등록,결의서 생성,구매요청 생성,여신 특별승인|body:본문 서식!|fields:입력항목(쉼표 구분)|keep:보존연한(년, 비우면 영구)#', { ...master, admin: true });
def('doc', 'approval', '결재 문서', 'no:문서번호|form:양식*@form|name:제목*|date:기안일~|amount:금액#|urgent:긴급?|secret:기밀?|body:내용!|file:첨부&|leaveKind:휴가종류=연차,오전반차,오후반차,병가,경조|from:휴가 시작~|to:휴가 종료~|account:비용계정@account|partner:거래처@partner|recvDept:수신부서@dept|evidence:증빙유형=세금계산서,계산서,신용카드,현금영수증,간이영수증,기타|payMethod:이체방식=계좌이체,현금,법인카드,개인카드(후정산),어음,기타|payAccount:계좌번호|payHolder:예금주', { seq: 'AP', custom: true, st: '임시저장,예약,진행중,승인,반려,회수' });
def('extdoc', 'approval', '외부 문서', 'no:등록번호|kind:구분*=접수,발송|date:받은 날·보낸 날*~|org:보낸 곳·받는 곳*|name:제목*|refNo:문서 번호(상대·시행)|dept:담당 부서@dept|owner:담당@employee|due:처리 기한~|file:첨부&|note:내용!', { seq: 'ED', cal: 'due', st: '접수대기,처리중,완료', flow: { 접수대기: [['처리 시작', '처리중'], ['완료', '완료']], 처리중: [['완료', '완료']] } });
def('deleg', 'approval', '부재중 위임', 'from:시작일*~|to:종료일*~|agent:대리 결재자*@employee|name:사유', { st: '사용,해제', flow: { 사용: [['해제', '해제']] }, self: true });
def('approvalrule', 'approval', '전결규정', 'form:양식@form|min:금액 이상#|max:금액 미만#|line:결재선(사번, 쉼표 구분)*|name:규정명*', { ...master, admin: true, tools: [['전결규정 자동 작성', 'approvalDefaults']] });

// ── work ──
def('task', 'work', '업무', 'name:제목*|assignee:담당*@employee|project:프로젝트@project|due:마감~|start:시작~|priority:우선순위=낮음,보통,높음,긴급|hours:예상 시간#|tags:태그|goal:목표@goal|reporter:지시자@employee|checklist:체크리스트(줄바꿈)!|file:첨부&|note:내용!', { board: 'status', cal: 'due', gantt: ['start', 'due'], anyFlow: true, st: '대기,진행,검토,완료,보류' });
def('goal', 'work', '목표', 'name:목표*|level:단계*=비전,회사,부서,팀|parent:상위 목표@goal|dept:부서@dept|target:목표값#|current:현재값#|unit:단위|period:기간|view:관점=재무,고객,내부 프로세스,학습·성장|leads:이끄는 목표@goal', { st: '순항,주의,위험,달성', anyFlow: true, tree: 'parent' });
def('kpi', 'work', '핵심지표', 'name:지표*|dept:부서@dept|month:월(YYYY-MM)*|target:목표*#|actual:실적#|weight:가중치#|unit:단위');
def('routine', 'work', '부서 루틴', 'name:루틴*|dept:부서@dept|cycle:주기*=매일,매주,매월|owner:담당@employee|last:최근 수행일~', { do: [['오늘 수행', 'routineDone', '사용']], st: '사용,중지', flow: { 사용: [['중지', '중지']], 중지: [['사용', '사용']] } });
def('tasktpl', 'work', '업무 템플릿', 'name:템플릿*|tasks:업무 목록(줄바꿈)*!|project:기본 프로젝트@project', { do: [['업무 만들기', 'tplRun', '사용']], st: '사용' });
def('taskrule', 'work', '자동화 규칙', 'name:규칙*|when:조건*=업무 완료,마감 지연,결재 승인,수주 확정,발주 확정,생산 착수,입사,퇴사,매월 초,분기 초,미수금 연체|then:실행*=담당자 알림,지시자 알림,후속 업무 생성|value:후속 업무 제목|owner:맡을 사람@employee|list:체크리스트(줄바꿈)!', { tools: [['기본 규칙 넣기', 'ruleDefaults']], st: '사용,중지', flow: { 사용: [['중지', '중지']], 중지: [['사용', '사용']] } });
def('repeat', 'work', '반복 업무', 'name:업무*|cycle:주기*=매일,매주,매월|day:요일(1-7)·일자#|assignee:담당*@employee|last:최근 생성일~', { st: '사용,중지', do: [['지금 생성', 'repeatRun', '사용']], flow: { 사용: [['중지', '중지']], 중지: [['사용', '사용']] } });
def('tag', 'work', '태그·필드', 'name:이름*|kind:구분=태그,필드|color:색상', master);
def('report', 'work', '업무 보고', 'date:일자*~|name:제목*|kind:구분=일일,주간,월간|done:한 일*!|plan:할 일!|issue:이슈!', { cal: 'date' });

// ── portal ──
def('notice', 'portal', '공지사항', 'name:제목*|body:내용*!|must:필독?|pin:고정?|file:첨부&', { feed: true, admin: true });
def('post', 'portal', '게시판', 'name:제목*|board:게시판*=자유,나눔,건의,질문|body:내용*!|file:첨부&', { feed: true, comments: true, mine: true });
def('congrats', 'portal', '경조사 안내', 'date:일자*~|kind:구분*=결혼,부고,돌잔치,칠순,출산|name:제목*|employee:당사자@employee|place:장소|account:마음 전하실 곳', { cal: 'date', mine: true });
def('poll', 'portal', '설문', 'name:질문*|options:보기(쉼표 구분)*|end:마감일~|anonymous:익명?', { custom: true, st: '진행중,마감', flow: { 진행중: [['마감', '마감']] }, mine: true });
def('reservation', 'portal', '자원 예약', 'kind:종류*=회의실,차량,장비|resource:자원*|date:날짜*~|from:시작*^|to:종료*^|employee:예약자@employee|name:목적*', { cal: 'date', auto: 'reserveCheck', mine: true, st: '승인,대기,취소,반납', flow: { 승인: [['취소', '취소'], ['반납', '반납']], 대기: [['승인', '승인'], ['취소', '취소']] } });
def('schedule', 'portal', '내 일정', 'name:일정*|date:날짜*~|from:시작^|to:종료^|place:장소|note:메모!', { cal: 'date', self: true });
def('library', 'portal', '자료실', 'name:자료명*|kind:분류=규정,양식,교육,디자인,기타|file:파일&|note:설명!', { mine: true });
def('wiki', 'portal', '위키', 'name:제목*|parent:상위 문서@wiki|body:내용*!', { feed: true, tree: 'parent' });
def('document', 'portal', '문서함', 'name:문서명*|kind:분류=계약,기획,보고,회의록|project:프로젝트@project|file:파일&|body:본문!', { mine: true });
def('share', 'portal', '파일공유방', 'name:방 이름*|members:함께 보는 사람|file:파일&|end:공유 종료일~', { mine: true });
def('vault', 'portal', '계정금고', 'name:서비스*|url:주소|user:아이디|secret:비밀번호*|note:메모', { self: true, encrypt: ['secret'] });
def('ticket', 'portal', '고객센터', 'name:제목*|kind:유형=사용 문의,오류 신고,기능 제안|body:내용*!|answer:답변!', { st: '접수,처리중,완료', flow: { 접수: [['처리 시작', '처리중']], 처리중: [['완료', '완료']] }, mine: true });
def('integration', 'portal', '외부 연동', 'name:연동 이름*|kind:서비스*=Slack,Jira,Trello,카카오워크,웹훅|url:수신 URL*', { admin: true, mask: ['url'], st: '사용,중지', flow: { 사용: [['중지', '중지']], 중지: [['사용', '사용']] } });

// ── mail · system ──
def('mail', 'mail', '메일', 'to:받는 사람*|cc:참조|name:제목*|body:내용!|file:첨부&', { custom: true, st: '임시,예약,보냄,받음,휴지통,스팸' });
def('extuser', 'system', '외부 계정', 'name:이름*|email:이메일*|kind:유형=세무사,거래처,게스트,파트너|scope:허용 범위|end:만료일~', { admin: true, st: '초대,사용,차단', flow: { 초대: [['사용', '사용']], 사용: [['차단', '차단']], 차단: [['사용', '사용']] } });
def('agent', 'system', '대행 연결', 'name:사무소명*|kind:구분*=세무사,BPO,세무사무소|bizno:사업자번호|scope:맡기는 범위=회계·세무,회계·세무+급여,전체 조회|manager:담당자|email:이메일', { admin: true, st: '신청,연결,해지', flow: { 신청: [['승인', '연결'], ['거절', '해지']], 연결: [['연결 해지', '해지']] } });
def('hold', 'system', '법적 보존', 'name:사건명*|target:보존 대상*=journal,doc,message,payslip,employee|from:시작일~|to:종료일~|note:사유!', { admin: true, st: '보존중,해제', flow: { 보존중: [['해제', '해제']] } });
def('support', 'system', '지원 접속 허용', 'name:사유*|from:시작일*~|to:종료일*~|scope:범위=조회,조회+수정', { admin: true, st: '허용,종료', flow: { 허용: [['종료', '종료']] } });
def('device', 'system', '로그인 기기', 'name:사용자*|agent:기기·브라우저|ip:접속 주소|last:마지막 로그인', { admin: true, custom: true, st: '대기,승인,차단', flow: { 대기: [['승인', '승인'], ['차단', '차단']], 승인: [['차단', '차단']], 차단: [['승인', '승인']] } });
def('permreq', 'system', '권한 승인 대기', 'name:대상*|what:바꿀 내용|by:요청한 관리자', { admin: true, custom: true, st: '대기,승인,반려' });
def('apikey', 'system', 'API 키', 'name:용도*|scope:권한*=조회,조회+쓰기|prefix:키 앞자리', { admin: true, custom: true, st: '사용,폐기', flow: { 사용: [['폐기', '폐기']] } });
def('control', 'system', '내부통제', 'name:통제 항목*|risk:위험=높음,중간,낮음|owner:책임자@employee|cycle:점검주기=매월,분기,매년|last:최근 점검일~|result:점검 결과!', { admin: true, st: '적정,미비,개선중', anyFlow: true });
def('subscription', 'system', '구독', 'name:항목*|qty:수량#|price:단가#|start:시작일~', { admin: true });

// Posted money/stock records are never edited: they can only be cancelled with a reversing entry.
for (const d of Object.values(E)) if (d.frozen) { d.do.push(['취소(반대 전표)', 'cancelPosted', d.st[0]]); d.st.push('취소'); }

// What was posted by a button can be taken back: status it goes back to. Books and stock get opposite entries (CMD.undo).
export const UNDO = { order: { 부분출고: '확정', 출고완료: '확정' }, grn: { 확정: '작성중' }, pinv: { 전기됨: '미매칭' }, preturn: { 확정: '작성중' }, customs: { 정산: '수리' }, wo: { 착수: '계획', 완료: '착수' }, subcon: { 정산: '입고' }, outreq: { 출고완료: '승인' }, inreq: { 입고완료: '승인' }, count: { 확정: '진행중' }, sitesale: { 전기됨: '수집' }, rebate: { 정산됨: '진행중' }, stmt: { 회계반영: '미반영' }, transfer: { 이체완료: '승인' }, note: { 결제: '보유' }, fxitem: { 평가완료: '미평가' }, welfare: { 지급: '신청' }, inotice: { 납부: '확정' }, severance: { 확정: '계산' }, asset: { 처분: '사용중', 폐기: '사용중' }, rcontract: { 렌탈중: '대기', 종료: '렌탈중' }, rbill: { 청구: '취소', 수납: '청구' } };
for (const k in UNDO) E[k].do.push([{ order: '출고 취소', grn: '검수 취소', wo: '착수·완료 취소', rcontract: '출고·회수 취소', rbill: '청구·수납 취소' }[k] || '처리 취소(반대 전표)', 'undo', Object.keys(UNDO[k]).join()]);
for (const k of ['leave', 'compday']) E[k].flow.승인 = [['승인 취소', '취소']];
for (const k of ['outreq', 'inreq']) E[k].flow.승인 = [['승인 취소', '승인대기']];

// Records that belong to one business site (corp of kind 지점; empty means the head office).
export const SITED = new Set('journal,trade,stmt,receipt,payment,quote,order,preq,rfq,po,grn,pinv,preturn,customs,wo,subcon,qc,move,outreq,inreq,count,warehouse,employee,payslip,contract,otherpay,inotice,insreport,yearend,severance,dcledger,recruit,asset,prepaid,rasset,rcontract,rbill,rdeposit,bankacct,card,transfer,note,deposit,fixedcost,fxitem,budget,taxfile,cashrcpt,gacontract,property,vehicle,insurance,utility,facility'.split(',').filter(k => E[k]));
for (const k of SITED) E[k].fields.push({ ...parseField('corp:사업자@corp'), site: true });

// Long forms open with the fields most entries need; the rest wait under one heading. Required fields always show.
export const BASIC = { partner: 'name bizno kind ceo tel email address terms', item: 'code name kind unit inPrice outPrice safety', employee: 'code name dept rank tel email joined kind baseSalary meal dependents', order: 'date partner due warehouse owner vat note', po: 'date partner due warehouse vat note', task: 'name assignee project due priority note', activity: 'date kind name partner owner nextDate note', move: 'date kind warehouse toWarehouse item qty price partner note', vehicle: 'name model own driver insurance inspect' };
// Extra inputs asked for before a command runs.
export const PARAMS = Object.fromEntries(Object.entries({
  woFinish: 'done:양품 수량*#|bad:불량 수량#|date:완료일~', stmtPost: 'account:상대 계정@account|partner:거래처@partner', journalReverse: 'date:역분개 일자*~', undo: 'date:취소 일자*~', orderInvoice: 'date:작성일자~', invoiceCancel: 'date:취소 일자~', orderReturn: 'date:반품일~', orderReturnPart: 'item:품목*@item|qty:돌아온 수량*#|date:반품일~|pay:대금(비우면 외상에서 빼기)=외상에서 빼기,예금으로 환불,현금으로 환불', outreqShip: 'date:출고일~', inreqReceive: 'date:입고일~', woStart: 'date:착수일~', subconPost: 'date:정산일~', transferDone: 'date:이체일~', noteSettle: 'date:결제일~', fxPost: 'date:평가일~', rbillPaid: 'date:수납일~', rebateSettle: 'date:정산일~',
  contractSign: 'signature:서명(이름 입력)*', contractRenew: 'end:새 만기일~', rentReturn: 'date:회수일*~', preqToPo: 'partner:거래처*@partner|warehouse:입고창고*@warehouse',
  recruitHire: 'code:사번*|dept:부서*@dept|rank:직위@rank|joined:입사일*~|baseSalary:기본급*#', orderShip: 'date:출고일~|warehouse:출고창고@warehouse', orderShipPart: 'item:품목*@item|qty:이번에 출고할 수량*#|date:출고일~|warehouse:출고창고@warehouse', applyTrade: 'trade:계산서*@trade|amount:붙일 금액(비우면 가능한 만큼)#', assetDispose: 'date:처분일*~|price:처분가액(공급가액)*#|partner:매수인@partner', assetScrap: 'date:폐기일*~', contractToFixed: 'account:비용계정*@account|day:매월 지급일#', cancelPosted: 'date:취소 일자*~',
  payrollRun: 'month:귀속월(YYYY-MM)*', payrollConfirm: 'month:귀속월(YYYY-MM)*', payrollPay: 'month:귀속월(YYYY-MM)*|date:지급일*~', leadConvert: 'amount:예상 금액#', rentPenalty: 'date:해지일*~|rate:위약금 요율(%, 비우면 정책값)#',
}).map(([k, v]) => [k, F(v)]));
// Company-made fields as normal field definitions, so forms, lists and validation treat them alike.
export const customFields = (list, key) => list.filter(c => c.entity === key).sort((a, b) => (a.order || 99) - (b.order || 99)).map(c => ({ key: 'cf_' + c.id, label: c.name, required: !!c.required, def: c.def, opts: c.kind === '선택' ? String(c.options || '').split(',').map(x => x.trim()).filter(Boolean) : undefined, type: { 숫자: 'number', 날짜: 'date', '예·아니오': 'bool', 선택: 'select' }[c.kind] || 'string' }));
