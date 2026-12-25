// Asks the signed-in person whether an AI app may use the ERP in their name.
import { $, esc, S, api, guard } from './ui.js';
export async function consent() {
  const b = Object.fromEntries(new URLSearchParams(location.search)), root = $('#app'); document.title = 'AI 연결 허용'; root.className = 'login'; const show = h => { root.innerHTML = `<main id="main" style="display:grid;place-items:center;grid-template-columns:1fr"><section class="card lg-c">${h}</section></main>`; };
  let x; try { x = await api('oauth/look', b); } catch (e) { show(`<h1>연결할 수 없습니다</h1><p>${esc(e.message)}</p><p><a class="b" href="/">처음으로</a></p>`); return; }
  show(`<h1>${esc(x.app)} 연결</h1><p><b>${esc(S.me.company.name)}</b>의 <b>${esc(S.me.user.name)}</b> 계정으로 회사 자료를 볼 수 있게 합니다. 허용하면 <b>${esc(x.host)}</b>(으)로 돌아갑니다.</p><ul><li>내가 볼 수 있는 거래·재고·업무 자료와 보고서를 읽습니다. 읽은 내용은 그 AI 회사로 전달됩니다.</li><li>개인 급여, 인사 상세, 주주·이사회, 계정금고, 메일, 결재 문서는 읽지 못합니다.</li><li>승인, 확정, 수정, 삭제는 하지 못합니다.</li></ul>${x.write ? '<p><label class="ckl"><input type="checkbox" id="cw"> 업무·일정·견적·임시 전표 같은 초안 등록도 허용</label></p>' : ''}<p class="note">직접 시작한 연결이 아니라면 거절하세요. 연결은 포털 › 내 AI 연결에서 언제든 끊을 수 있습니다.</p><div class="fa"><button class="b" data-n>거절</button><button class="b p" data-y>허용</button></div>`);
  const end = deny => guard(async () => { location.href = (await api('oauth/approve', { ...b, deny, write: !!$('#cw')?.checked })).go; }); $('[data-y]').onclick = end(false); $('[data-n]').onclick = end(true);
}
