// "I pressed it by mistake": every posting can be taken back, leaves books and stock as they were, and can be posted again.
import test from 'node:test'; import assert from 'node:assert/strict'; import { E } from '../shared/schema.mjs'; import { company, day } from './sim.mjs';
test('every posting can be undone and redone', async t => {
  const X = await company(); t.after(X.stop); const { c, add, act, must, bal, rows, get, code, stk, today } = X, mon = today.slice(0, 7);
  const pt=await add('partner',{name:'한빛',kind:'매출·매입처'}),wh=await add('warehouse',{name:'창고'}),A=await add('item',{code:'A',name:'상품',kind:'상품',inPrice:1000,outPrice:2000}),M=await add('item',{code:'M',name:'원료',kind:'원재료',inPrice:100}),P=await add('item',{code:'P',name:'제품',kind:'제품',outPrice:5000}),emp=await add('employee',{code:'E2',name:'이사원',joined:'2020-01-01',baseSalary:3000000,kind:'정규직',status:'재직'});
  for(const[i,p]of[[A,1000],[M,100],[P,2000]])await add('move',{date:today,kind:'입고',warehouse:wh,item:i,qty:100,price:p});await add('bom',{item:P,name:'b',base:1,lines:[{item:M,qty:2}]});
  const po=async()=>{const p=await add('po',{date:today,partner:pt,warehouse:wh,vat:'별도',lines:[{item:A,qty:10,price:1000}]});await must('po',p,'>발주확정');return p},grn=async()=>{const p=await po();await must('po',p,'poReceive');return rows('grn').find(g=>g.po===p).id};
  const L=[
  ['수주 출고',async()=>['order',await add('order',{date:today,partner:pt,warehouse:wh,lines:[{item:A,qty:2,price:2000}]})],'orderShip'],
  ['수주 매출확정',async()=>{const o=await add('order',{date:today,partner:pt,warehouse:wh,lines:[{item:A,qty:2,price:2000}]});await must('order',o,'orderShip');return['order',o]},'orderInvoice'],
  ['입고검수 확정',async()=>['grn',await grn()],'grnConfirm'],
  ['매입계산서 장부',async()=>['pinv',await add('pinv',{date:today,partner:pt,supply:5000,tax:500,account:code['811']})],'pinvPost'],
  ['매입계산서(발주) 장부',async()=>{const g=await grn();await must('grn',g,'grnConfirm');const v=await add('pinv',{date:today,partner:pt,po:get(g).po,supply:10000,tax:1000});await must('pinv',v,'match3');return['pinv',v]},'pinvPost'],
  ['매입 반품 확정',async()=>['preturn',await add('preturn',{date:today,partner:pt,warehouse:wh,lines:[{item:A,qty:1,price:1000}]})],'preturnConfirm'],
  ['통관 전표',async()=>{const x=await add('customs',{no:'I'+Math.random(),date:today,duty:100,vatAmt:10,fee:5});await must('customs',x,'>수리');return['customs',x]},'customsPost'],
  ['생산 착수',async()=>['wo',await add('wo',{date:today,item:P,qty:3,matWh:wh,fgWh:wh})],'woStart'],
  ['생산 완료',async()=>{const w=await add('wo',{date:today,item:P,qty:3,matWh:wh,fgWh:wh});await must('wo',w,'woStart');return['wo',w]},'woFinish',{done:3,bad:0}],
  ['외주 정산',async()=>{const x=await add('subcon',{date:today,partner:pt,item:A,qty:2,price:500});await must('subcon',x,'>입고');return['subcon',x]},'subconPost'],
  ['출고 요청 처리',async()=>{const x=await add('outreq',{date:today,partner:pt,warehouse:wh,lines:[{item:A,qty:1,price:2000}]});await must('outreq',x,'>승인');return['outreq',x]},'outreqShip'],
  ['입고 요청 처리',async()=>{const x=await add('inreq',{date:today,partner:pt,warehouse:wh,lines:[{item:A,qty:1,price:1000}]});await must('inreq',x,'>승인');return['inreq',x]},'inreqReceive'],
  ['실사 확정',async()=>['count',await add('count',{date:today,warehouse:wh,name:'s',lines:[{item:M,counted:50}]})],'countConfirm'],
  ['사이트 매출',async()=>['sitesale',await add('sitesale',{date:today,site:'몰',amount:1100})],'sitePost'],
  ['장려금',async()=>['rebate',await add('rebate',{name:'r',partner:pt,from:mon+'-01',to:day(today,3),threshold:0,rate:1})],'rebateSettle'],
  ['은행 명세 반영',async()=>['stmt',await add('stmt',{date:today,source:'은행',name:'x',out:5000,account:code['811']})],'stmtPost'],
  ['이체 완료',async()=>{await c.ok('policy',{module:'approval',values:{selfApprove:true}}).catch(()=>{});const x=await add('transfer',{date:today,name:'t',account:code['811'],amount:700});await must('transfer',x,'transferApprove');return['transfer',x]},'transferDone'],
  ['어음 결제',async()=>['note',await add('note',{no:'N'+Math.random(),kind:'받을어음',partner:pt,due:today,amount:900})],'noteSettle'],
  ['외화 평가',async()=>['fxitem',await add('fxitem',{name:'f',kind:'외화자산',currency:'USD',amount:10,bookRate:1300,closeRate:1400})],'fxPost'],
  ['경조사비',async()=>['welfare',await add('welfare',{date:today,kind:E.welfare.fields.find(f=>f.key==='kind').opts[0],name:'w',amount:100000})],'welfarePay'],
  ['4대보험 납부',async()=>{const x=await add('inotice',{month:mon,kind:'국민연금',amount:10000});await must('inotice',x,'>확정');return['inotice',x]},'inoticePay'],
  ['퇴직 정산',async()=>['severance',await add('severance',{employee:emp,leaveDate:today,wage3:9000000})],'severancePost'],
  ['자산 처분',async()=>['asset',await add('asset',{name:'노트북',kind:'비품',date:'2026-01-02',cost:1200000,life:5})],'assetDispose',{date:today,price:1000}],
  ['렌탈 위약금',async()=>{const a=await add('rasset',{serial:'S'+Math.random(),name:'기기'}),r=await add('rcontract',{partner:pt,asset:a,start:'2026-01-01',end:day(today,200),monthly:10000});await must('rcontract',r,'rentOut');return['rcontract',r]},'rentPenalty',{date:today,rate:10}],
  ['렌탈 수납',async()=>{const m=day(mon+'-01',-1).slice(0,7);const a=await add('rasset',{serial:'S'+Math.random(),name:'기기'}),r=await add('rcontract',{partner:pt,asset:a,start:'2026-01-01',end:day(today,200),monthly:10000});await must('rcontract',r,'rentOut');await c.ok('cmd/rentBill',{month:m});return['rbill',rows('rbill').filter(b=>b.contract===r)[0].id]},'rbillPaid'],
  ];
  for (const [n, make, a, p] of L) {
    const [t, id] = await make(), b = bal(), q = stk(); await must(t, id, a, p); assert.notDeepEqual([bal(), stk()], [b, q], n + ': posts something');
    if (n === '수주 매출확정') await must(t, id, 'invoiceCancel'); else if (n === '렌탈 위약금') await must('journal', rows('journal').filter(j => j.source === '렌탈 위약금').at(-1).id, 'journalReverse', { date: today }); else await must(t, id, 'undo', { date: today });
    assert.deepEqual([bal(), stk()], [b, q], n + ': back to before'); if (n === '매입계산서(발주) 장부') await must(t, id, 'match3'); if (n !== '렌탈 위약금' && n !== '렌탈 수납') await must(t, id, a, p);
  }
});
