import './account-menu.js';

const links = [...document.querySelectorAll('.header nav a[href^="#"]')];
const sections = links.map(link => document.getElementById(link.hash.slice(1)));
if (sections.length) {
  let scheduled = false;
  function updateSection() {
    scheduled = false;
    const active = sections.find(section => {
      if (!section) return false;
      const bounds = section.getBoundingClientRect();
      return bounds.top <= 160 && bounds.bottom > 160;
    });
    links.forEach((link, index) => {
      if (active && sections[index] === active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }
  window.addEventListener('scroll', () => {
    if (!scheduled) requestAnimationFrame(updateSection);
    scheduled = true;
  }, {passive: true});
  updateSection();
}
