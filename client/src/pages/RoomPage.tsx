import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, TextArea } from '@heroui/react';
import type { RoomView } from '@wax-museum/shared';
import { roomRequest } from '../lib/rooms';

const skills = {physique:'体魄',mind:'心智',empathy:'感性'};
const outcomes = {success:'成功',cost:'付出代价的成功',fail:'失败'};

function Memory({entry}:{entry:NonNullable<RoomView['me']>['memories'][number]}) {
  const {check,intent,text} = entry;
  return <div className="room-memory">
    {intent && <p className="muted-copy">你尝试 · {intent}</p>}
    {check && <details>
      <summary>{skills[check.skill]}检定 · {check.score} / {check.difficulty} · {outcomes[check.tier]}</summary>
      <p>属性 {check.score-check.roll-check.bonus+check.danger*5} + 掷骰 {check.roll} + 专长 {check.bonus} − 危险 {check.danger*5}</p>
    </details>}
    <p>{text}</p>
  </div>;
}

export function RoomPage() {
  const {id} = useParams();
  return <Room key={id} id={id!}/>;
}

function Room({id}:{id:string}) {
  const [room,setRoom]=useState<RoomView>();
  const [line,setLine]=useState('');
  const [intent,setIntent]=useState('');
  const [endTurn,setEndTurn]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [offline,setOffline]=useState('');
  const [copied,setCopied]=useState(false);
  const [privateOpen,setPrivateOpen]=useState(false);
  function accept(next:RoomView) {
    setRoom(old=>old && old.revision>next.revision?old:next);
  }
  useEffect(()=>{
    if (room?.phase==='ended') return;
    let stopped=false;
    let timer:number;
    async function refresh() {
      try {
        const next=await roomRequest(id);
        if (!stopped) {accept(next);setOffline('');}
      } catch (e) {if (!stopped) setOffline((e as Error).message);}
      if (!stopped) timer=window.setTimeout(refresh,3000);
    }
    void refresh();
    return ()=>{stopped=true;clearTimeout(timer);};
  },[id,room?.phase]);

  async function send(type:string,seat?:string) {
    if (!room || busy) return;
    setBusy(true);
    setError('');
    try {
      const next=await roomRequest(id,{type,revision:room.revision,id:seat,endTurn,intent:type==='say'?line:type==='turn' && active?.human?intent:''});
      accept(next);
      if (type==='say') setLine('');
      if ((type==='turn' && active?.human) || type==='pass') { setIntent(''); setEndTurn(false); }
    } catch (e) {setError((e as Error).message);}
    finally {setBusy(false);}
  }
  const active=room?.cast.find(a=>a.id===room.current);
  const me=room?.me;
  const self=room?.cast.find(a=>a.id===(me?.id ?? room?.mySeat));
  const mine=me && active?.id===me.id;
  const lobby=room?.phase==='lobby';
  const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);

  return <main className="shell room">
    <Link to="/" className="eyebrow">← 蜡像馆 · 返回大厅</Link>
    {offline && <p role="alert" className="error-copy">{offline}</p>}
    {!room && !offline && <p>正在进入房间…</p>}
    {room && <>
      <header>
        <p className="panel-kicker">{lobby?'入场选角':room.ending?'终局':'第 '+room.round+(room.limit?' / '+room.limit:'')+' 轮'} · {({puzzle:'解谜',survival:'生存',versus:'对抗'})[room.mode]}</p>
        <h1>{room.title}</h1>
        <p>{room.opening}</p>
        <strong>{room.objective}</strong>
      </header>
      {lobby && <section className="section-surface">
        <h2>选择身份</h2>
        <p>{local?'本机地址仅限这台电脑。可用另一浏览器或隐私窗口加入。':'把邀请链接发给朋友，开局前选好各自身份。'} 空位由 AI 接手。</p>
        <div className="room-cast">{room.cast.map(a=>
          <button key={a.id} className={'mode-option '+(self===a?'mode-option-active':'')} disabled={busy||a.human} onClick={()=>send('seat',a.id)}>
            <strong>{a.name} · {self===a?'你':a.human?'已选':'可选'}</strong><span>{a.identity}</span>
            {a.stats && <span>{a.trait} · 体 {a.stats.physique} / 心 {a.stats.mind} / 感 {a.stats.empathy}</span>}
          </button>)}</div>
        <div className="hero-actions">
          <Button variant="outline" onClick={async()=>{
            try {await navigator.clipboard.writeText(location.origin+'/room/'+id);setCopied(true);}
            catch {setError('请复制地址栏里的房间链接');}
          }}>{copied?'已复制':'复制邀请链接'}</Button>
          {room.host?<Button variant="primary" isDisabled={!self || busy} onClick={()=>send('start')}>开始游戏</Button>:<p>等待房主开始</p>}
        </div>
      </section>}
      {!lobby && !me && <p>本局已经开始，请使用选角时的浏览器回到房间。</p>}
      {me && <div className="room-grid">
        <aside>
          <section className="section-surface">
            <h2>{self?.name} · {self?.out?'已出局':me.condition}</h2>
            <p>{self?.identity}</p>
            {self?.stats && <>
              <strong>{self.trait} · 体魄 {self.stats.physique}　心智 {self.stats.mind}　感性 {self.stats.empathy}</strong>
              <p>生命 {me.hp}/3　理智 {me.san}/3　危险 {room.danger}/9</p>
            </>}
            <button className="eyebrow" onClick={()=>setPrivateOpen(!privateOpen)}>{privateOpen?'收起秘密':'查看我的秘密与目标'}</button>
            {privateOpen && <><p>{me.secret}</p><strong>{me.agenda}</strong><p>{me.achieved?'已达成 · '+me.achieved:room.ending?'未达成':'进行中'}</p></>}
            <p>随身物品 · {me.inventory.join('、') || '无'}</p>
          </section>
          <section className="section-surface">
            <h2>{me.place}</h2><p>{me.scene}</p>
            <p>在场 · {me.nearby.join('、') || '独处'}</p>
            <p>可见物件 · {me.objects.join('、') || '暂无'}</p>
          </section>
          <section className="section-surface">
            <h2>行动顺序</h2>
            <details><summary>查看检定规则</summary>
              <p>每轮掷两枚六面骰决定先后。每次行动消耗 1 点，可提前交棒。查看已有信息免费。</p>
              <p>有风险时，属性 × 15 加上 0 至 99 的骰值，专长适用加 10，每级危险减 5。达到难度即成功，差 1 到 15 点需付代价，差更多则失败。</p>
            </details>
            {room.cast.map(a=><p key={a.id}>{a===active?'▸ ':''}{a.name} · {a.out?'已出局':a===self?'你':a.human?'玩家':'AI'}{!a.out && a.ap!==undefined && ' · 先攻 '+(a.initiative ?? '末位')+' · 行动点 '+a.ap}</p>)}
          </section>
        </aside>
        <section className="section-surface">
          <h2>{room.ending?'结局':mine?'轮到你行动':active?.name+' 的回合'}</h2>
          {room.ending && <strong>{room.ending}</strong>}
          {me.memories.length===0 && <p>你的所见所闻将记录在这里。</p>}
          {me.memories.at(-1) && <div aria-live="polite"><Memory entry={me.memories.at(-1)!}/></div>}
          {me.guide && !room.ending && <p className="muted-copy">{me.guide}</p>}
          {active && (mine || !active.human) && <>
            {mine && <TextArea aria-label="自然语言行动" placeholder="写下你想做的事、说的话，或想隐瞒的意图…" rows={4} maxLength={1600} value={intent} onChange={e=>setIntent(e.target.value)}/>}
            {mine && (self?.ap ?? 0)>1 && <label><input type="checkbox" checked={endTurn} onChange={e=>setEndTurn(e.target.checked)}/> 行动后交棒</label>}
            <Button variant="primary" isDisabled={busy || (mine && !intent.trim())} onClick={()=>send('turn')}>
              {busy?'正在推演，请稍候…':mine?'执行行动':'推进 AI 回合'}
            </Button>
            {mine && <Button variant="outline" isDisabled={busy} onClick={()=>send('pass')}>结束回合</Button>}
          </>}
          {me.canSpeak && active && <details>
            <summary>现场发言 · 本轮免费一次</summary>
            <p className="muted-copy">同一地点的人会听到原话。要试探、威胁或说服，请用行动。</p>
            <TextArea aria-label="现场发言" rows={2} maxLength={300} value={line} onChange={e=>setLine(e.target.value)}/>
            <Button variant="outline" isDisabled={busy || !line.trim()} onClick={()=>send('say')}>说给在场的人</Button>
          </details>}
          {me.memories.length>1 && <details><summary>之前的见闻</summary>
            {me.memories.slice(0,-1).reverse().map((entry,i)=><div key={i}>第 {entry.round} 轮<Memory entry={entry}/></div>)}
          </details>}
        </section>
      </div>}
      {error && <p className="error-copy" role="alert">{error}</p>}
    </>}
  </main>;
}
