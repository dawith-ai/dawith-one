// What a new colleague may open, chosen by the work they do. 1 view, 2 edit, 3 manage. Groupware is open to everyone.
export const ROLES = {
  일반: {}, 영업: { sales: 2, logistics: 1 }, '구매·물류': { purchase: 2, logistics: 2, sales: 1 }, 생산: { production: 2, logistics: 2 }, 회계: { accounting: 3, sales: 1, purchase: 1, ga: 1 }, '인사·총무': { hr: 3, ga: 2 }, 렌탈: { rental: 2, sales: 1 }, 임원: { dashboard: 1, accounting: 1, sales: 1, purchase: 1, production: 1, logistics: 1, rental: 1, ga: 1 }, '전체 관리자': {},
};
// Modules that cannot be put away, because others depend on them.
export const CORE = ['portal', 'approval', 'messenger', 'system'];
