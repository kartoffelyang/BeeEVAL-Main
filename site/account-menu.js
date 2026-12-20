let identitySignature;
const signature=user=>JSON.stringify(user?[user.id,user.username,user.display_name,user.role,user.membership_tier,user.capabilities]:null);
const avatarKey = 'beeeval-header-initial';
const header = document.querySelector('.header');
const pending = header?.querySelector('.account-pending span');
try {
  const initial = sessionStorage.getItem(avatarKey);
  if (pending && initial) pending.textContent = initial;
} catch { /* Storage is optional. */ }

function rememberInitial(user) {
  try {
    if (user) sessionStorage.setItem(avatarKey, Array.from(user.display_name || user.username || 'U')[0].toUpperCase());
    else sessionStorage.removeItem(avatarKey);
  } catch { /* The server session remains authoritative. */ }
}

export const accountSession = fetch('/api/session', {
  credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15000)
}).then(async response => {
  if (response.status === 401) return {user:null};
  if (!response.ok) throw Error('Session unavailable');
  const data = await response.json();
  if (!Object.hasOwn(data, 'user')) throw Error('Invalid session');
  return data;
});
accountSession.then(({user}) => mountAccountMenu(user)).catch(() => {
  // Keep the neutral account link usable when session verification is unavailable.
});

// Keep the return URL and scroll position within this tab, including hash anchors.
document.addEventListener('click',event=>{
 const link=event.target.closest('a[href]');if(!link)return;
 const url=new URL(link.href,location.href);
 if(url.origin!==location.origin||url.pathname!=='/login.html'||url.searchParams.has('account')||url.searchParams.has('logout')||['/login.html','/account.html'].includes(location.pathname))return;
 const back=location.pathname+location.search+location.hash;
 sessionStorage.setItem('beeeval-login-origin',JSON.stringify({url:back,scroll:window.scrollY}));
 if(!url.searchParams.has('return')){url.searchParams.set('return',back);link.href=url.href}
},true);
try{
 const saved=JSON.parse(sessionStorage.getItem('beeeval-login-origin')||'null');
 if(saved?.url===location.pathname+location.search+location.hash){
  const restore=()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{const previous=document.documentElement.style.scrollBehavior;document.documentElement.style.scrollBehavior='auto';window.scrollTo({top:saved.scroll||0,behavior:'instant'});sessionStorage.removeItem('beeeval-login-origin');requestAnimationFrame(()=>{document.documentElement.style.scrollBehavior=previous})}));
  if(document.readyState==='complete')restore();else window.addEventListener('load',restore,{once:true});
 }
}catch{}
let syncing=false;
async function refreshIdentity(){
 if(syncing||document.visibilityState==='hidden'||['/login.html','/account.html'].includes(location.pathname))return;
 syncing=true;try{const response=await fetch('/api/session',{credentials:'same-origin',cache:'no-store'});if(response.ok){const {user}=await response.json();if(identitySignature===undefined)mountAccountMenu(user);else if(signature(user)!==identitySignature){rememberInitial(user);location.reload()}}}catch{}finally{syncing=false}
}
window.addEventListener('focus',refreshIdentity);document.addEventListener('visibilitychange',refreshIdentity);
function mountChipWorkbench(user) {
 for (const target of document.querySelectorAll('#rankings-preview .rankings-teaser-heading, .rankings-hero .rankings-actions')) {
  const existing = target.querySelector('[data-chip-workbench]');
  if (user?.role !== 'admin') { existing?.remove(); continue; }
  if (existing) continue;
  const link = document.createElement('a');
  link.href = '/chip-eval/';
  link.dataset.chipWorkbench = '';
  link.className = target.closest('#rankings-preview') ? 'text-link rankings-teaser-link' : 'button solid';
  link.dataset.zh = '进入芯片评测中台 →';
  link.dataset.en = 'Open chip workbench →';
  link.textContent = document.documentElement.lang === 'en' ? link.dataset.en : link.dataset.zh;
  target.append(link);
 }
 const teaserLink = document.querySelector('#rankings-preview a.rankings-teaser-link[href="/rankings.html"] span[data-zh]');
 if (teaserLink) {
  if (user?.role === 'admin') {
   teaserLink.dataset.zh = '查看芯片跑分榜（管理员）';
   teaserLink.dataset.en = 'Open chip rankings (Admin)';
   teaserLink.textContent = document.documentElement.lang === 'en' ? teaserLink.dataset.en : teaserLink.dataset.zh;
  }
 }
 if (user?.role === 'admin' && document.body?.classList.contains('rankings-page')) {
  const mainEl = document.querySelector('main.rankings-main');
  if (mainEl && !mainEl.dataset.cbLoading) {
   mainEl.dataset.cbLoading = 'true';
   if (!document.querySelector('link[data-chip-rankings-css]')) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = '/chip-eval/rankings-board.css';
    css.dataset.chipRankingsCss = '';
    document.head.append(css);
   }
   import('/chip-eval/rankings-board.js')
    .then((mod) => mod.mountAdminChipRankings?.({ mainEl, user }))
    .catch(() => { delete mainEl.dataset.cbLoading; });
  }
 }
}
// Shared header account control for every company page.
export function mountAccountMenu(user){
 rememberInitial(user);
 if (header) header.dataset.accountReady = "true";
 identitySignature=signature(user);
 mountChipWorkbench(user);
 if(!user)return;
 document.querySelectorAll('.member-entry,.mobile-member').forEach(entry=>{
  if(entry.matches('.mobile-member')){entry.textContent='会员中心';entry.href='/account.html';return}
  entry.hidden=true;
  let menu=entry.parentElement.querySelector('.account-menu');
  if(!menu){
   menu=document.createElement('div');menu.className='account-menu';
   menu.innerHTML='<button class="account-avatar" type="button" aria-haspopup="true" aria-expanded="false" aria-label="账号菜单"></button><div class="account-dropdown" hidden><strong class="account-name"></strong><span class="account-tier"></span><a href="/account.html">会员中心</a><button type="button" class="account-signout">退出登录</button><p role="status" aria-live="polite"></p></div>';
   entry.after(menu);
   const toggle=menu.querySelector('.account-avatar'),panel=menu.querySelector('.account-dropdown');
   const close=()=>{panel.hidden=true;toggle.setAttribute('aria-expanded','false')};
   toggle.addEventListener('click',()=>{const open=panel.hidden;panel.hidden=!open;toggle.setAttribute('aria-expanded',String(open))});
   document.addEventListener('click',event=>{if(!menu.contains(event.target))close()});
   menu.addEventListener('keydown',event=>{if(event.key==='Escape'){close();toggle.focus()}});
   menu.querySelector('.account-signout').addEventListener('click',async event=>{
    const button=event.currentTarget,status=menu.querySelector('[role=status]');button.disabled=true;
    try{const response=await fetch('/api/logout',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});if(!response.ok)throw Error();rememberInitial(null);location.reload()}
    catch{status.textContent='退出失败，请重试。';button.disabled=false}
   });
  }
  let adminLink=menu.querySelector('.admin-permissions-entry');
  if(user.role==='admin'&&!adminLink){adminLink=document.createElement('a');adminLink.className='admin-permissions-entry';adminLink.href='/data/admin/users';adminLink.textContent='账号权限管理';adminLink.target='_blank';adminLink.rel='noopener';menu.querySelector('.account-signout').before(adminLink)}
  if(user.role!=='admin')adminLink?.remove();
  const name=user.display_name||user.username||'U';
  menu.querySelector('.account-avatar').textContent=Array.from(name)[0].toUpperCase();
  menu.querySelector('.account-avatar').title=name;
  menu.querySelector('.account-name').textContent=name;
  menu.querySelector('.account-tier').textContent=({admin:'管理员',free:'Free',base:'Base',plus:'Plus',pro:'Pro',max:'Max',trial:'试用会员'})[user.capabilities?.level||user.membership_tier]||'会员';
 });
}
