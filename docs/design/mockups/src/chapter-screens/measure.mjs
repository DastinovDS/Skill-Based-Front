// Opens every chapter at every size and interface scale and says what does not fit: `Start` out of view, words
// over it, a name of the map cut, a target under 44 px.
//
//   mise exec -- node docs/design/mockups/src/chapter-screens/measure.mjs
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const req = createRequire(resolve(import.meta.dirname, '../../../../../apps/client/package.json'));
const { chromium } = req('@playwright/test');
const root = resolve(import.meta.dirname, '../../chapter-screens.html');
const S={desktop:[1280,800],phone:[390,844],sideways:[844,390],side360:[740,360],phone360:[360,640],small:[1024,640],low:[1280,720],large:[1920,1080],tablet:[768,1024]};
const b=await chromium.launch(); let bad=0,n=0;
for(const [size,[w,h]] of Object.entries(S)) for(const scale of (w>=1024?['1','1.25','1.5']:['1'])) for(const moment of ['new','all']){
  const p=await b.newPage({viewport:{width:Math.max(w+32,1100),height:h+260}});
  p.on('pageerror',e=>console.log('ERR',e.message));
  await p.goto(`file://${root}#still=true&moment=${moment}&scale=${scale}&size=${size==='side360'?'sideways':size}`); await p.waitForSelector('body[data-ready]');
  if(size==='side360') await p.evaluate(()=>{const f=document.getElementById('frame');f.style.width='740px';f.style.height='360px'});
  await p.waitForTimeout(300);
  const f=p.frames()[1];
  const seats=await f.$$eval('[data-seat]',e=>e.map(x=>x.dataset.seat));
  for(const s of seats){ n++;
    await f.evaluate(s=>document.querySelector(`[data-seat="${s}"]`).click(),s); await p.waitForTimeout(80);
    const r=await f.evaluate(()=>{
      const out=[]; const R=e=>e.getBoundingClientRect(); const g=R(document.querySelector('.go')); const a=R(document.querySelector('.area'));
      if(g.bottom>a.bottom+1||g.top<a.top) out.push(`start ${Math.round(g.bottom-a.bottom)} past`);
      const w=R(document.querySelector('.words')),ac=R(document.querySelector('.detail .acts')); const list=document.querySelector('.detail.list');
      if(!list&&[...document.querySelector('.words').children].some(c=>R(c).height&&R(c).bottom>ac.top+1)) out.push('words over Start');
      if(document.documentElement.scrollWidth>innerWidth) out.push('x overflow');
      const m=document.querySelector('.map svg'), mb=R(m);
      for(const t of m.querySelectorAll('text')){const x=R(t); if(x.left<mb.left-1||x.right>mb.right+1||x.top<mb.top-1||x.bottom>mb.bottom+1) out.push('name '+t.textContent)}
      const slab=document.querySelector('.beside'); if(slab){const s=R(slab);if(mb.bottom>s.bottom||mb.right>s.right)out.push('map out')}
      for(const e of document.querySelectorAll('.area button, .bar button')){const x=R(e); if(x.height&&x.height<43.5) out.push('small '+(e.dataset.seat??e.textContent.trim())+' '+x.height.toFixed(0))}
      const form=['road','split','list'].find(c=>document.querySelector('.area.'+c)); return [form,[...new Set(out)]];
    });
    if(r[1].length){bad++;console.log(size,scale,moment,s,r[0],r[1].join('; '))}
  }
  await p.close();
}
console.log(n,'checked',bad,'with findings'); await b.close();
