import {localize} from './locale.js';
const menu=document.querySelector('.menu'),nav=document.querySelector('.header nav');menu?.addEventListener('click',()=>{const open=nav.classList.toggle('open');menu.setAttribute('aria-expanded',String(open))});nav?.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>{nav.classList.remove('open');menu?.setAttribute('aria-expanded','false')}));

document.querySelectorAll('[data-contact]').forEach(button=>button.addEventListener('click',()=>window.dispatchEvent(new CustomEvent('beeeval:contact',{detail:{subject:localize(button.dataset.contact,button.dataset.contactEn||button.textContent.trim())}}))));
