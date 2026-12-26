// Column names used by other Korean accounting and ERP programs, so their exported files line up without retyping headers.
export const A = {
  partner: { name: '거래처명,거래처,상호,상호(이름),회사명,업체명', bizno: '사업자등록번호,사업자번호,등록번호,사업자(주민)번호', ceo: '대표자,대표자명,대표자성명', tel: '전화,전화번호,대표전화', email: '이메일,전자우편,메일', address: '주소,사업장주소', kind: '거래처구분,거래구분,유형', code: '거래처코드,코드' },
  item: { code: '품목코드,품번,상품코드,제품코드', name: '품목명,품명,상품명,제품명', kind: '품목구분,품목유형,재고구분', spec: '규격,규격정보', unit: '단위,재고단위', inPrice: '입고단가,매입단가,구매단가', outPrice: '출고단가,판매단가,매출단가', safety: '안전재고,안전재고수량', barcode: '바코드' },
  employee: { code: '사번,사원번호,사원코드', name: '성명,이름,사원명', dept: '부서,부서명', rank: '직급,직위', joined: '입사일,입사일자', left: '퇴사일,퇴사일자', baseSalary: '기본급,월급', birth: '생년월일', tel: '휴대폰,핸드폰,연락처,전화번호', email: '이메일,메일', bankNo: '계좌번호', bankName: '은행,은행명' },
  account: { code: '계정코드,코드,과목코드', name: '계정과목,계정명,계정과목명,과목명', group: '구분,분류,성격' },
  asset: { name: '자산명,고정자산명', kind: '자산구분,자산유형,계정과목', date: '취득일,취득일자', cost: '취득가액,취득원가,취득금액', life: '내용연수' },
  quote: { no: '견적번호,번호', date: '견적일,견적일자,일자,날짜', partner: '거래처,거래처명,고객,공급처,업체명', due: '납기일,납기일자,납품일', owner: '담당자,담당', note: '비고,적요', line_item: '품목코드,품목,품번,품목명,품명,상품코드,상품명,제품명,자재명', line_qty: '수량', line_price: '단가', line_note: '줄비고' },
  order: { no: '수주번호,주문번호,번호', date: '수주일,수주일자,주문일,주문일자,일자,날짜', partner: '거래처,거래처명,고객,공급처,업체명', due: '납기일,납기일자,납품일', owner: '담당자,담당', note: '비고,적요', line_item: '품목코드,품목,품번,품목명,품명,상품코드,상품명,제품명,자재명', line_qty: '수량', line_price: '단가', line_note: '줄비고' },
  po: { no: '발주번호,번호', date: '발주일,발주일자,일자,날짜', partner: '거래처,거래처명,고객,공급처,업체명', due: '납기일,납기일자,납품일', owner: '담당자,담당', note: '비고,적요', line_item: '품목코드,품목,품번,품목명,품명,상품코드,상품명,제품명,자재명', line_qty: '수량', line_price: '단가', line_note: '줄비고' },
  journal: { date: '전표일자,일자,거래일자,날짜,월일,일자-no.', no: '전표번호,번호,no,전표no', account: '계정코드,계정과목,계정과목명,계정명,과목코드', debit: '차변,차변금액,차변(금액)', credit: '대변,대변금액,대변(금액)', partner: '거래처,거래처명', note: '적요,적요명,내용' },
};
const norm = s => String(s).toLowerCase().replace(/[*\s]/g, '');
export const JOURNAL = [['date', '전표일자', 1], ['no', '전표번호'], ['account', '계정(코드나 이름)', 1], ['debit', '차변', 1], ['credit', '대변', 1], ['partner', '거래처'], ['note', '적요']].map(([key, label, required]) => ({ key, label, required: !!required, type: ['debit', 'credit'].includes(key) ? 'number' : key === 'date' ? 'date' : 'text' }));
// For each header the field it most likely means, each field used once.
export function match(type, fields, headers) {
  // The surest name first: a sheet with both 번호 (the row) and 주문번호 means the second.
  const out = headers.map(() => ''); for (const f of fields) for (const a of [f.label, f.key, ...(A[type]?.[f.key] || '').split(',')]) { const i = a ? headers.findIndex((h, i) => !out[i] && norm(h) === norm(a)) : -1; if (i >= 0) { out[i] = f.key; break; } }
  return out;
}
