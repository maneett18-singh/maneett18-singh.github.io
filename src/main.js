import './style.css';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

// Top bar: solid once the page scrolls, current section underlined
const bar = $('.bar');
const onScroll = () => bar.classList.toggle('solid', scrollY > 24);
addEventListener('scroll', onScroll, { passive: true }); onScroll();
const menu = $('.menu');
const setMenu = (open) => { bar.classList.toggle('open', open); menu.setAttribute('aria-expanded', open); menu.textContent = open ? 'Close' : 'Menu'; };
menu.addEventListener('click', () => setMenu(!bar.classList.contains('open')));
$('.bar nav').addEventListener('click', () => setMenu(false));
addEventListener('keydown', (e) => { if (e.key === 'Escape' && bar.classList.contains('open')) { setMenu(false); menu.focus(); } });
const links = new Map($$('.bar nav a').map((a) => [a.hash.slice(1), a]));
const spy = new IntersectionObserver((es) => {
  for (const e of es) if (links.has(e.target.id)) links.get(e.target.id).classList.toggle('on', e.isIntersecting);
}, { rootMargin: '-45% 0px -54% 0px' });
$$('main section[id]').forEach((s) => spy.observe(s));

// Videos load from YouTube only after a click. Thumbnails load lazily.
for (const b of $$('.video')) {
  const id = b.dataset.video, img = new Image();
  img.loading = 'lazy'; img.alt = ''; img.referrerPolicy = 'no-referrer';
  if (b.dataset.thumb) img.src = b.dataset.thumb; // own image instead of the YouTube still
  else {
    img.src = `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`;
    img.onload = () => { if (img.naturalWidth < 200) img.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`; };
    img.onerror = () => { img.onerror = null; img.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`; };
  }
  b.append(img);
  b.addEventListener('click', () => {
    const box = document.createElement('div'); box.className = 'video playing';
    const f = document.createElement('iframe'); f.className = 'video-frame';
    f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
    f.title = b.getAttribute('aria-label').replace('Play video: ', '');
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true;
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    box.append(f); b.replaceWith(box); f.focus();
  });
}

// Project filter
const filters = $$('.filters button'), items = $$('[data-tags]');
for (const b of filters) b.addEventListener('click', () => {
  for (const o of filters) o.setAttribute('aria-pressed', o === b);
  const f = b.dataset.filter;
  for (const i of items) i.hidden = f !== 'all' && !i.dataset.tags.split(' ').includes(f);
});

// 3D hero
const hero = $('.hero'), toggle = $('#toggle'), reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const bars = ['l', 'r'].flatMap((s) => Array.from({ length: 7 }, () => $(`#bars-${s}`).appendChild(document.createElement('i'))));
const out = { episode: $('#t-episode'), phase: $('#t-phase'), stacked: $('#t-stacked') };
const put = (el, v) => { if (el.textContent !== v) el.textContent = v; };
let n = 0;
function onTelemetry({ episode, phase, stacked, joints }) {
  put(out.episode, String(episode)); put(out.phase, phase); put(out.stacked, `${stacked} / 3`);
  if (n++ % 3) return;
  joints.forEach((j, i) => bars[i].style.setProperty('--v', ((j.q - j.limit[0]) / (j.limit[1] - j.limit[0])).toFixed(3)));
}

async function start() {
  const { createHero } = await import('./scene/hero.js');
  const scene = await createHero({ canvas: $('#stage'), insets: $$('.feed'), onTelemetry, reducedMotion: reduced });
  let wanted = !reduced, inView = true;
  const sync = () => {
    if (wanted && inView && !document.hidden) scene.play(); else scene.pause();
    toggle.textContent = wanted ? 'Pause' : 'Play';
  };
  toggle.disabled = false; toggle.removeAttribute('aria-pressed');
  toggle.addEventListener('click', () => { wanted = !wanted; sync(); });
  new IntersectionObserver(([e]) => { inView = e.isIntersecting; sync(); }).observe(hero);
  document.addEventListener('visibilitychange', sync);
  hero.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'touch') scene.look(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1);
  });
  hero.classList.add('ready'); sync();
  if (import.meta.env.DEV) window.__hero = scene;
}
start().catch((err) => { console.error(err); toggle.textContent = 'No 3D'; hero.classList.add('no-3d'); });
