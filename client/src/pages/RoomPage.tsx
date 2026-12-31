import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import type { RoomView } from '@wax-museum/shared';
import { roomRequest } from '../lib/rooms';

const skills = {physique:'体魄',mind:'心智',empathy:'感性'};
const outcomes = {success:'成功',cost:'付出代价的成功',fail:'失败'};

function Gauge({label,value,max,tone}:{label:string;value?:number;max:number;tone:string}) {
  if (value===undefined) return null;
  return <div className={'gauge '+tone}>{label}
    <span aria-hidden="true">{Array.from({length:max},(_,i)=><i key={i} className={i<value?'filled':''}/>)}</span>
    {value}/{max}
  </div>;
}

function Memory({entry}:{entry:NonNullable<RoomView['me']>['memories'][number]}) {
  const {check,intent,text} = entry;
  return <div className="room-memory">
    {intent && <p className="subtle">你尝试 · {intent}</p>}
    {check && <details className={check.tier}>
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
  const [panel,setPanel]=useState<'actor'|'scene'>();
  const [talk,setTalk]=useState(false);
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
      if (type==='say') {setLine('');setTalk(false);}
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

  const speaking=me?.canSpeak && (talk || !mine);
  const latest=me?.memories.at(-1);
  return <main className={'museum '+(lobby?'lobby':'play')}>
    <header className="mast">
      <Link to="/" className="back">← 蜡像馆</Link>
      {room && <span className="caption">{lobby?'入场选角':room.ending?'终局':'第 '+room.round+(room.limit?' / '+room.limit:'')+' 轮'}　·　{({puzzle:'解谜',survival:'生存',versus:'对抗'})[room.mode]}</span>}
    </header>
    {offline && <p role="alert">{offline}</p>}
    {!room && !offline && <p>正在进入房间…</p>}
    {room && <>
      <h1>{room.title}</h1>
      {(lobby || !me) && <p>{room.opening}</p>}
      <p className="objective">{room.objective}</p>
      {lobby && <section className="paper">
        <h2>选择身份</h2>
        <small>{local?'本机房间可用另一浏览器或隐私窗口加入。':'将邀请链接发给朋友，开局前选好身份。'} 空位由 AI 接手。</small>
        <div className="dossiers">{room.cast.map((a,i)=>
          <button key={a.id} aria-pressed={self===a} disabled={busy||a.human} onClick={()=>send('seat',a.id)}>
            <span className="caption">档案 0{i+1}　/　{self===a?'已选 · 你':a.human?'已有人选':'可选'}</span>
            <b>{a.name}</b>{a.identity}
            {a.stats && <small>{a.trait}　<br/>体魄 {a.stats.physique}　心智 {a.stats.mind}　感性 {a.stats.empathy}</small>}
          </button>)}</div>
        <footer>
          <button className="line" onClick={async()=>{
            try {await navigator.clipboard.writeText(location.origin+'/room/'+id);setCopied(true);}
            catch {setError('请复制地址栏里的房间链接');}
          }}>{copied?'已复制':'复制邀请链接'}</button>
          {room.host?<button className="gold" disabled={!self || busy} onClick={()=>send('start')}>开始游戏</button>:<p>等待房主开始</p>}
        </footer>
      </section>}
      {!lobby && !me && <p>本局已经开始，请使用选角时的浏览器回到房间。</p>}
      {me && <>
        <div className="pocket">
          <button aria-expanded={panel==='actor'} onClick={()=>setPanel(panel==='actor'?undefined:'actor')}>{self?.name} · 角色</button>
          <button aria-expanded={panel==='scene'} onClick={()=>setPanel(panel==='scene'?undefined:'scene')}>{me.place} · 现场</button>
        </div>
        <div className="desk">
          <aside className={'actor '+(panel==='actor'?'shown':'')}>
            <div className="caption">我的角色</div>
            <h2>{self?.name} · {self?.out?'已出局':me.condition}</h2>
            <p>{self?.identity}</p>
            {self?.stats && <small>{self.trait}<br/>体魄 {self.stats.physique}　心智 {self.stats.mind}　感性 {self.stats.empathy}</small>}
            <Gauge label="生命" value={me.hp} max={3} tone="hp"/>
            <Gauge label="理智" value={me.san} max={3} tone="san"/>
            <button className="secret" aria-expanded={privateOpen} onClick={()=>setPrivateOpen(!privateOpen)}>{privateOpen?'收起秘密':'查看我的秘密与目标'}</button>
            {privateOpen && <><p>{me.secret}</p><strong>{me.agenda}</strong><p>{me.achieved?'已达成 · '+me.achieved:room.ending?'未达成':'进行中'}</p></>}
            <div className="caption divider">随身物品</div>{me.inventory.join('、') || '无'}
            <div className="caption divider">行动顺序</div>
            {room.cast.map(a=><div key={a.id} className={a===active?'current':''}>
              {a===active?'▸ ':''}{a.name} · {a.out?'已出局':a===self?'你':a.human?'玩家':'AI'}
              {!a.out && a.ap!==undefined && <small>先攻 {a.initiative ?? '末位'}　行动点 {a.ap}</small>}
            </div>)}
          </aside>
          <aside className={'scene '+(panel==='scene'?'shown':'')}>
            <div className="caption">当前地点</div>
            <h2>{me.place}</h2><p>{me.scene}</p>
            <Gauge label="危险" value={room.danger} max={9} tone="risk"/>
            <div className="caption divider">在场人物</div>{me.nearby.join('、') || '独处'}
            <div className="caption divider">可见物件</div>{me.objects.join('、') || '暂无'}
            <details className="divider"><summary>查看检定规则</summary>
              <p>每轮掷两枚六面骰决定先后。每次行动消耗 1 点，可提前交棒。查看已有信息免费。</p>
              <p>有风险时，属性 × 15 加上 0 至 99 的骰值，专长适用加 10，每级危险减 5。达到难度即成功，差 1 到 15 点需付代价，差更多则失败。</p>
            </details>

          </aside>
          <section className="paper chronicle">
            <div className="caption">现场见闻　/　{me.place}</div>
            <div className="story" aria-live="polite">
              {latest ? <Memory key={me.memories.length} entry={latest}/> : <p>{room.opening}</p>}
              {room.ending && <strong>{room.ending}</strong>}
            </div>
            {me.guide && !room.ending && <small>{me.guide}</small>}
            {latest && <details><summary>开场与之前的见闻</summary>
              <p>{room.opening}</p>
              {me.memories.slice(0,-1).map((entry,i)=><div key={i}>第 {entry.round} 轮<Memory entry={entry}/></div>)}
            </details>}
            <div className="turn divider">
              <h2>{room.ending?'结局':mine?'轮到你行动':active?.name+' 的回合'}</h2>
              {mine && self?.ap!==undefined && <strong>剩余 {self.ap} 行动点</strong>}
            </div>
            {active && <>
              {mine && me.canSpeak && <div className="channels">
                <button aria-pressed={!speaking} onClick={()=>setTalk(false)}>行动 · 1 点</button>
                <button aria-pressed={!!speaking} onClick={()=>setTalk(true)}>现场发言 · 免费一次</button>
              </div>}
              {speaking && <>
                <small>同一地点的人会听到原话。试探、威胁或说服请用行动。</small>
                <textarea aria-label="现场发言" placeholder="说给在场的人听…" rows={2} maxLength={300} disabled={busy} value={line} onChange={e=>setLine(e.target.value)}/>
                <button className="line" disabled={busy || !line.trim()} onClick={()=>send('say')}>说给在场的人</button>
              </>}
              {mine && !speaking && <>
                <textarea aria-label="自然语言行动" placeholder="写下你想做的事，或想隐瞒的意图…" rows={3} maxLength={1600} disabled={busy} value={intent} onChange={e=>setIntent(e.target.value)}/>
                {(self?.ap ?? 0)>1 && <label><input type="checkbox" checked={endTurn} disabled={busy} onChange={e=>setEndTurn(e.target.checked)}/> 行动后交棒</label>}
              </>}
              {((mine && !speaking) || !active.human) && <footer>
                {mine && <button className="line" disabled={busy} onClick={()=>send('pass')}>结束回合</button>}
                <button className="gold" disabled={busy || (mine && !intent.trim())} onClick={()=>send('turn')}>
                  {busy?'正在推演…':mine?'执行行动':'推进 AI 回合'}
                </button>
              </footer>}
            </>}
            {error && <p role="alert">{error}</p>}
          </section>
        </div>
      </>}
      {error && !me && <p role="alert">{error}</p>}
    </>}
  </main>;
}
