/**
 * End-to-end system tests: navigation, server-side security checks and
 * screen sizes, run in a real browser against a running copy of YML.
 *
 *   npm run build && ADMIN_DEMO_PASSWORD=... npm start      (terminal 1)
 *   ADMIN_DEMO_PASSWORD=... npm run test:e2e                (terminal 2)
 *
 * E2E_URL defaults to http://localhost:3000. The rate-limit cases send
 * bursts of requests, so do not point this at the live site repeatedly.
 * Needs a Playwright browser once: npx playwright install chromium
 */
const { chromium } = require('playwright');
const B=(process.env.E2E_URL||'http://localhost:3000').replace(/\/$/,'');
const DEMO_PASSWORD=process.env.ADMIN_DEMO_PASSWORD||''; const res=[]; let n=0;
function rec(group,name,expected,actual,pass){res.push({id:group+'-'+String(++n).padStart(2,'0'),group,name,expected,actual,pass});}
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport:{width:1366,height:850} });
  const go=async r=>{await p.goto(B+r,{waitUntil:'networkidle',timeout:30000}).catch(()=>{}); await p.waitForTimeout(1500); return (await p.innerText('body')).replace(/\s+/g,' ');};
  // Navigation
  let t=await go('/');
  await p.getByText('Start Tracking Free').first().click(); await p.waitForURL('**/auth/signup',{timeout:8000}).catch(()=>{});
  rec('NAV','Landing "Start Tracking Free" opens registration','/auth/signup',p.url().replace(B,''),p.url().endsWith('/auth/signup'));
  await go('/'); await p.getByText('Explore as Guest').first().click(); await p.waitForTimeout(2500);
  rec('NAV','Landing "Explore as Guest" opens the public feed','/feed',p.url().replace(B,''),p.url().includes('/feed'));
  await go('/auth/login'); await p.getByRole('link',{name:/sign up/i}).first().click(); await p.waitForTimeout(2000);
  rec('NAV','Sign-in page links to registration','/auth/signup',p.url().replace(B,''),p.url().endsWith('/auth/signup'));
  for (const [label,path] of [['Search','/search'],['My Lists','/lists'],['Settings','/settings'],['Home','/feed']]) {
    await go('/feed'); await p.getByRole('link',{name:label,exact:true}).first().click(); await p.waitForTimeout(2000);
    rec('NAV',`Menu link "${label}" opens its page`,path,p.url().replace(B,''),p.url().replace(B,'').startsWith(path));
  }
  t=await go('/settings'); rec('NAV','Guest opening Settings is asked to sign in','Sign-in message', t.includes('Sign in to manage settings')?'Sign-in message shown':'Settings shown', t.includes('Sign in to manage settings'));
  await go('/welcome'); await p.waitForTimeout(1500);
  rec('NAV','Guest opening the welcome questions is sent to sign in','/auth/login',p.url().replace(B,''),p.url().includes('/auth/login'));
  t=await go('/admin'); rec('NAV','Guest opening the admin dashboard is refused','"Moderators only"', t.includes('Moderators only')?'"Moderators only" shown':'Dashboard shown', t.includes('Moderators only'));
  t=await go('/does-not-exist'); rec('NAV','Unknown address shows a not-found page','"Page not found"', t.includes('Page not found')?'"Page not found" shown':'Other', t.includes('Page not found'));
  t=await go('/search'); rec('NAV','Search page stays usable when providers are unreachable','Friendly error, no crash', t.includes('Search is unavailable')?'"Search is unavailable" message':'Other', t.includes('Search is unavailable'));
  // Admin demo
  await go('/admin-demo');
  await p.locator('input[type=password]').fill('wrong-password'); await p.getByRole('button',{name:/unlock/i}).click(); await p.waitForTimeout(1500);
  t=(await p.innerText('body')).replace(/\s+/g,' ');
  rec('NAV','Demo admin panel rejects a wrong password','Access refused', /incorrect|wrong|invalid/i.test(t)&&t.includes('Unlock')?'Refused with error message':'Opened', /incorrect|wrong|invalid/i.test(t)&&t.includes('Unlock'));
  await p.locator('input[type=password]').fill(DEMO_PASSWORD); await p.getByRole('button',{name:/unlock/i}).click(); await p.waitForTimeout(2500);
  t=(await p.innerText('body')).replace(/\s+/g,' ');
  rec('NAV','Demo admin panel opens with the right password','Dashboard shown', /Open reports|Overview/i.test(t)?'Dashboard shown':'Not opened', /Open reports|Overview/i.test(t));
  const tabs = await p.getByRole('tab').allInnerTexts();
  let ok=0; for (const tb of tabs){ await p.getByRole('tab',{name:tb}).click(); await p.waitForTimeout(500); if (await p.getByRole('tab',{name:tb}).getAttribute('aria-selected')==='true') ok++; }
  rec('NAV',`All ${tabs.length} dashboard tabs open (${tabs.join(', ')})`,`${tabs.length} of ${tabs.length}`,`${ok} of ${tabs.length}`,ok===tabs.length&&tabs.length>0);
  // API / security
  const ctx=p.request;
  let r=await ctx.get(B+'/api/media?query=x&category=bogus'); rec('SEC','Unknown media category is rejected','HTTP 400',`HTTP ${r.status()}`,r.status()===400);
  r=await ctx.get(B+'/api/recommendations'); rec('SEC','Recommendations without a login token','HTTP 401',`HTTP ${r.status()}`,r.status()===401);
  r=await ctx.get(B+'/api/recommendations',{headers:{Authorization:'Bearer forged.token.value'}}); rec('SEC','Recommendations with a forged token','HTTP 401',`HTTP ${r.status()}`,r.status()===401);
  let codes=[]; for(let i=0;i<7;i++){ const x=await ctx.post(B+'/api/admin-demo',{data:{password:'guess'+i},headers:{'x-forwarded-for':'10.9.9.9'}}); codes.push(x.status()); }
  rec('SEC','Password guessing on the demo admin login (7 tries in a minute)','Blocked after 5 (HTTP 429)',codes.join(', '),codes.includes(429));
  let st=[]; for(let i=0;i<65;i++){ const x=await ctx.get(B+'/api/media?query=a&category=bogus',{headers:{'x-forwarded-for':'10.8.8.8'}}); st.push(x.status()); }
  const first=st.indexOf(429); rec('SEC','Media API flooding (65 requests in a minute)','Blocked after 60 (HTTP 429)', first>=0?`Request ${first+1} got HTTP 429`:'Never blocked', first===60);
  // Screen sizes
  const sizes=[['Phone',375,812],['Tablet',768,1024],['Laptop',1366,768],['Desktop',1920,1080]];
  const pages=[['Landing','/'],['Sign in','/auth/login'],['Registration','/auth/signup'],['Feed','/feed'],['Search','/search'],['Admin demo','/admin-demo']];
  const grid=[];
  for (const [sn,w,hh] of sizes){ const q=await b.newPage({viewport:{width:w,height:hh}}); const row=[sn+` (${w}px)`];
    for (const [pn,path] of pages){ await q.goto(B+path,{waitUntil:'networkidle'}).catch(()=>{}); await q.waitForTimeout(1200);
      // Count a page only if its stylesheet loaded; an unstyled page can never overflow.
      const styled=await q.evaluate(()=>getComputedStyle(document.body).backgroundColor!=='rgba(0, 0, 0, 0)');
      const over=await q.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth); row.push(styled&&over<=1);
    }
    grid.push(row); await q.close(); }
  if (process.argv.includes('--json')) console.log(JSON.stringify({res,grid,pages:pages.map(x=>x[0])},null,1));
  else {
    for (const r of res) console.log(`${r.pass?'PASS':'FAIL'}  ${r.id}  ${r.name}  ->  ${r.actual}`);
    console.log('\nNo sideways scrolling (' + pages.map(x=>x[0]).join(', ') + '):');
    for (const g of grid) console.log('  ' + g[0] + ': ' + g.slice(1).map(v=>v?'ok':'OVERFLOW').join(', '));
  }
  const failed = res.filter(r=>!r.pass).length + grid.flat().filter(v=>v===false).length;
  console.log(`\n${res.length - res.filter(r=>!r.pass).length}/${res.length} cases passed; ${failed} problem(s).`);
  process.exitCode = failed ? 1 : 0;
  await b.close();
})();
