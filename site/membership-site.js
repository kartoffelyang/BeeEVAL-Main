import {localize} from './locale.js';
import {mountAccountMenu} from '/account-menu.js';
const menu=document.querySelector('.menu'),nav=document.querySelector('.header nav');menu?.addEventListener('click',()=>{const open=nav.classList.toggle('open');menu.setAttribute('aria-expanded',String(open))});nav?.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>{nav.classList.remove('open');menu?.setAttribute('aria-expanded','false')}));
fetch('/api/session',{credentials:'same-origin'}).then(r=>r.ok?r.json():{}).then(({user})=>{mountAccountMenu(user)}).catch(()=>{});

document.querySelectorAll('[data-contact]').forEach(button=>button.addEventListener('click',()=>window.dispatchEvent(new CustomEvent('beeeval:contact',{detail:{subject:localize(button.dataset.contact,button.dataset.contactEn||button.textContent.trim())}}))));
