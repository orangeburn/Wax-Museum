import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { build,loadEnv,preview } from 'vite';
import {network} from './friend-network.mjs';

const live=process.argv.includes('--live');
const fixture=process.argv.includes('--failover');
const direct=process.argv.includes('--direct');
if (live) {
  const env=loadEnv('production','client','VITE_SUPABASE_');
  assert.ok(/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env.VITE_SUPABASE_URL),'Missing Supabase URL');
  assert.ok(/^sb_publishable_[\w-]+$/.test(env.VITE_SUPABASE_PUBLISHABLE_KEY),'Missing publishable key');
}
if (direct) {
  process.env.VITE_SUPABASE_URL='';
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY='';
}
if (fixture) {
  process.env.VITE_SUPABASE_URL='https://fixture.supabase.co';
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY='sb_publishable_fixture';
}
const outDir=fixture||live||direct?'node_modules/.vite/network-test':'dist';
if (fixture||live||direct) await build({root:'client',build:{outDir},logLevel:'error'});

const world = {
  title:'极夜', opening:'日落', objective:'守住北站', laws:['没有魔法'],
  tensions:['停电'], facts:[{id:'truth',truth:'塔已失守'}],
  places:[{id:'hall',name:'大厅',scene:'空旷'}],
  cast:['one','two'].map(id=>({id,stats:{physique:2,mind:4,empathy:3},trait:'观星',
    specialty:'mind',name:id,identity:'来客',secret:'密令'+id,agenda:'计划'+id,condition:'无伤',place:'hall'})),
  items:[{id:'pen',name:'钢笔',at:'hall',state:'完好',hidden:false}]
};
const ruling = {
  kind:'resolve',reason:'暗中成功',outcome:'success',actors:[],scenes:[],items:[],
  perceptions:[{who:'one',text:'北风刮起'},{who:'two',text:'发现暗门'}]
};

async function layout(page) {
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow at '+page.url());
}

async function play(browser,origin,locale,heading,mode) {
  const host = await browser.newPage();
  const guest = await browser.newPage({viewport:{width:360,height:760},isMobile:true,hasTouch:true});
  const errors = [];
  const pages = [host,guest];
  try {
    const net=mode && await network(host,guest,mode);
    for (const page of pages) {
      page.setDefaultTimeout(15000);
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('https://fonts.googleapis.com/**',route=>route.fulfill({contentType:'text/css',body:''}));
      await page.addInitScript(({locale,host,origin})=>{
        if (location.origin!==origin) return;
        localStorage.setItem('wax.language',locale);
        if (host) localStorage.setItem('wax-museum.llm-settings',JSON.stringify({
          apiKey:'test-only',baseUrl:location.origin+'/mock',model:'fixture'
        }));
      },{locale,host:page===host,origin});
    }
    let calls=0;
    await host.route('**/mock/chat/completions',async route=>{
      const content=JSON.stringify(calls++===0?world:ruling);
      if (mode==='cut' && calls===2) {
        await net.cut();
        await new Promise(resolve=>setTimeout(resolve,1200));
      }
      return route.fulfill({json:{choices:[{message:{content}}]}});
    });
    await host.goto(origin+'/create');
    await host.locator('.online input').first().check();
    await host.locator('#premise').fill('北站');
    await host.locator('.field-select').first().selectOption('2');
    await host.locator('form .gold').click();
    await host.waitForURL('**/room/p2p-*');
    await host.evaluate(()=>{navigator.clipboard.writeText=async value=>{window.invite=value}});
    await host.locator('.lobby footer .line').click();
    const invite=await host.evaluate(()=>window.invite);
    assert.equal(invite,host.url());
    await guest.goto(invite);
    await guest.getByRole('heading',{name:heading}).waitFor();
    await layout(guest);
    await guest.locator('form textarea').fill('Luna');
    await guest.locator('form .gold').click();
    await guest.locator('.dossiers').waitFor();
    await guest.getByText({'zh-CN':'等待房主开始','zh-TW':'等待房主開始',en:'Waiting for host'}[locale]).waitFor();
    await layout(guest);
    await host.locator('.dossiers button').first().click();
    await guest.locator('.dossiers button:disabled').waitFor();
    await guest.locator('.dossiers button').nth(1).click();
    await host.locator('.dossiers').getByText(/Luna/).waitFor();
    assert.equal(await guest.locator('.lobby .gold').count(),0);
    await host.locator('.lobby .gold').click();
    await guest.locator('.pocket button').first().click();
    for (const [page,id,other] of [[host,'one','two'],[guest,'two','one']]) {
      await page.locator('.secret').click();
      await page.getByText('密令'+id).waitFor();
      assert.ok(!(await page.locator('body').textContent()).includes('密令'+other));
      await layout(page);
    }
    await guest.locator('.pocket button').first().click();
    if (await host.locator('.chronicle footer .line').count()) await host.locator('.chronicle footer .line').click();
    await guest.locator('.channels button').last().click();
    await guest.locator('.chronicle textarea').fill('Hello Luna');
    await guest.locator('.chronicle button.line').click();
    for (const page of pages) await page.locator('.story').getByText(/Hello Luna/).waitFor();
    await guest.locator('.chronicle textarea').fill('秘密搜索');
    await guest.locator('.chronicle .gold').click();
    await guest.locator('.story').getByText('发现暗门').waitFor();
    await layout(guest);
    await host.locator('.story').getByText('北风刮起').waitFor();
    assert.doesNotMatch(await host.locator('body').textContent(),/秘密搜索|发现暗门/);
    assert.doesNotMatch(await guest.locator('body').textContent(),/北风刮起|塔已失守|暗中成功/);
    assert.equal(calls,2);
    await guest.reload();
    await guest.locator('.story').getByText('发现暗门').waitFor();
    assert.equal(await guest.evaluate(()=>localStorage.getItem('wax-museum.llm-settings')),null);
    if (!mode || mode==='blocked') {
      await host.goto('about:blank');
      await guest.getByRole('alert').waitFor({timeout:40000});
      await host.goto(invite);
      await guest.getByRole('alert').waitFor({state:'hidden',timeout:45000});
      await guest.locator('.story').getByText('发现暗门').waitFor();
    }
    // Passing may start a new round where the same player wins initiative again.
    const save='wax.solo.'+new URL(invite).pathname.split('/').pop();
    const revision=await host.evaluate(k=>JSON.parse(localStorage.getItem(k)).revision,save);
    await guest.locator('.chronicle footer .line').click();
    await host.waitForFunction(([k,v])=>JSON.parse(localStorage.getItem(k)).revision===v+1,[save,revision]);
    await guest.waitForFunction(()=>!document.querySelector('.chronicle footer .line:disabled, [role=alert]'));
    await layout(guest);
    assert.equal(calls,2);
    net?.check();
    assert.deepEqual(errors,[]);
    console.log(mode||locale,'passed');
  } catch(e) {
    for (const page of pages) console.error((await page.locator('body').innerText()).slice(-350));
    console.error(errors);
    throw e;
  } finally {
    await Promise.all(pages.map(p=>p.close()));
  }
}

const channel=process.env.PW_CHANNEL || (existsSync(chromium.executablePath()) ? 'chromium' : 'chrome');
const browser=await chromium.launch({channel,args:fixture||direct?['--disable-features=WebRtcHideLocalIpsWithMdns']:[]});
try {
  const server=await preview({root:'client',build:{outDir},configFile:false,preview:{host:'127.0.0.1',port:0}});
  try {
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    const locales=[['zh-CN','加入好友房间'],['zh-TW','加入好友房間'],['en','Join a friend’s game']];
    const modes=live?['live']:direct?['direct','direct','direct']:fixture?['cut','timeout','down','blocked']:[undefined,undefined,undefined];
    for (const [i,mode] of modes.entries()) await play(browser,origin,...locales[i%3],mode);
  } finally { await server.close(); }
} finally { await browser.close(); }
