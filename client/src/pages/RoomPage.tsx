import {t} from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import type { RoomView } from '@wax-museum/shared';
import {connectRoom,identity,join} from '../lib/peer-room';
import { roomRequest } from '../lib/rooms';

function Gauge({label,value,max,tone}:{label:string;value?:number;max:number;tone:string}) {
  if (value===undefined) return null;
  return <div className={'gauge '+tone}>{label}
    <span aria-hidden="true">{Array.from({length:max},(_,i)=><i key={i} className={i<value?'filled':''}/>)}</span>
    {value}/{max}
  </div>;
}

function Memory({entry}:{entry:NonNullable<RoomView['me']>['memories'][number]}) {
const skills = {physique:t("体魄"),mind:t("心智"),empathy:t("感性")};
const outcomes = {success:t("成功"),cost:t("付出代价的成功"),fail:t("失败")};

  const {check,intent,text} = entry;
  return <div className="room-memory">
    {intent && <p className="subtle">{t("你尝试 ·")} {intent}</p>}
    {check && <details className={check.tier}>
      <summary>{skills[check.skill]} {t("检定 ·")} {check.score} / {check.difficulty} · {outcomes[check.tier]}</summary>
      <p>{t("属性")} {check.score-check.roll-check.bonus+check.danger*5} {t("+ 掷骰")} {check.roll} {t("+ 专长")} {check.bonus} {t("− 危险")} {check.danger*5}</p>
    </details>}
    <p>{text}</p>
  </div>;
}

export function RoomPage() {
  const {id} = useParams();
  return <Room key={id} id={id!}/>;
}

function Room({id}:{id:string}) {
  const friends=id.startsWith('p2p-');
  const [user,setUser]=useState(()=>friends?identity(id):null);
  const [name,setName]=useState('');
  const session=useRef<ReturnType<typeof connectRoom> | undefined>(undefined);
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
  const [paused,setPaused]=useState(false);
  const pending=useRef<AbortController | undefined>(undefined);
  useEffect(()=>()=>pending.current?.abort(),[]);
  function accept(next:RoomView) {
    setRoom(old=>old && old.revision>next.revision?old:next);
  }
  useEffect(()=>{
    if (!user) return;
    const connection=session.current=connectRoom(id,user,accept,setOffline);
    return ()=>connection.close();
  },[id,user]);
  useEffect(()=>{
    if (friends || room?.phase==='ended') return;
    let stopped=false;
    let timer:number;
    async function refresh() {
      try {
        const next=await roomRequest(id);
        if (!stopped) {accept(next);setOffline('');}
      } catch (e) {if (!stopped) setOffline((e as Error).message);}
      if (!stopped && !id.startsWith('solo-')) timer=window.setTimeout(refresh,3000);
    }
    void refresh();
    return ()=>{stopped=true;clearTimeout(timer);};
  },[id,room?.phase]);

  async function send(type:string,seat?:string,controller?:AbortController) {
    if (!room || busy) return;
    setBusy(true);
    setError('');
    try {
      const signal=controller && solo ? AbortSignal.any([controller.signal,AbortSignal.timeout(180000)]) : undefined;
      const command={type,revision:room.revision,id:seat,endTurn,signal,intent:type==='say'?line:type==='turn' && active?.human?intent:''};
      const next=await (friends?session.current!.send(command):roomRequest(id,command));
      accept(next);
      if (type==='say') {setLine('');setTalk(false);}
      if ((type==='turn' && active?.human) || type==='pass') { setIntent(''); setEndTurn(false); }
    } catch (e) {
      if (!controller?.signal.aborted) setError((e as Error).message);
      if (controller || waiting) setPaused(true);
    } finally {pending.current=undefined;setBusy(false);}
  }
  const active=room?.cast.find(a=>a.id===room.current);
  const me=room?.me;
  const self=room?.cast.find(a=>a.id===(me?.id ?? room?.mySeat));
  const mine=me && active?.id===me.id;
  const lobby=room?.phase==='lobby';
  const solo=id.startsWith('solo-');
  const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);

  const clock=room?.clock;
  const waiting=room?.phase==='playing' && (clock?.responding || active?.human===false);
  const automatic=waiting && room?.host && (friends || !self?.out);
  useEffect(()=>{
    if (!automatic || paused || busy || error || offline) return;
    const timer=window.setTimeout(()=>{
      const controller=new AbortController();
      pending.current=controller;
      void send(clock?.responding?'respond':'turn',undefined,controller);
    },clock ? 650 : 1100);
    return ()=>clearTimeout(timer);
  },[automatic,paused,busy,error,offline,room?.revision]);
  const speaking=me?.canSpeak && (talk || (!mine && (!automatic || paused)));
  const latest=me?.memories.at(-1);
  const memories=me?.memories ?? [];
  let first=Math.max(0,memories.length-1);
  if (solo) while (first>0 && !memories[first]?.intent && memories[first]?.round===memories[first-1]?.round) first--;
  return <main className={'museum '+(lobby?'lobby':'play')}>
    <header className="mast">
      <Link to="/" className="back">{t("← 蜡像馆")}</Link>
      {room && <span className="caption">{lobby?t("入场选角"):room.ending?t("终局"):clock?t("剩余")+' '+clock.remaining+' '+t("分钟"):t("回合")+' '+room.round+(room.limit?' / '+room.limit:'')}　·　{({puzzle:t("解谜"),survival:t("生存"),versus:t("对抗")})[room.mode]}</span>}
    </header>
    {offline && <p role="alert">{offline}</p>}
    {friends && !user && <form className="paper" onSubmit={e=>{e.preventDefault();if(name.trim()) setUser(join(id,name));}}>
      <h1>{t("加入好友房间")}</h1>
      <p>{t("房主可查看完整剧情并负责推演。请只加入信任的房间，无需 API Key。")}</p>
      <label>{t("昵称")}<textarea required rows={1} maxLength={24} value={name} onChange={e=>setName(e.target.value)}/></label>
      <button className="gold" disabled={!name.trim()}>{t("加入房间")}</button>
    </form>}
    {!friends && !room && !offline && <p>{t("正在读取故事…")}</p>}
    {room && <>
      <h1>{room.title}</h1>
      {(lobby || !me) && <p>{room.opening}</p>}
      <p className="objective">{room.objective}</p>
      {lobby && <section className="paper">
        <h2>{t("选择身份")}</h2>
        <small>{solo?t("你扮演一名角色，其余角色由 AI 接手。"):local && !friends?t("本机房间可用另一浏览器或隐私窗口加入。"):t("将邀请链接发给朋友，开局前选好身份。")}</small>
        <div className="dossiers">{room.cast.map((a,i)=>
          <button key={a.id} aria-pressed={self===a} disabled={busy||a.human} onClick={()=>send('seat',a.id)}>
            <span className="caption">{t("档案 0")}{i+1}　/　{self===a?t("已选 · 你"):a.human?(a.nickname || (friends?t("房主"):t("已有人选"))):t("可选")}</span>
            <b>{a.name}</b>{a.identity}
            {a.stats && <small>{a.trait}　<br/>{t("体魄")} {a.stats.physique}　{t("心智")} {a.stats.mind}　{t("感性")} {a.stats.empathy}</small>}
          </button>)}</div>
        <footer>
          {!solo && <button className="line" onClick={async()=>{
            try {await navigator.clipboard.writeText(location.origin+'/room/'+id);setCopied(true);}
            catch {setError(t("请复制地址栏里的房间链接"));}
          }}>{copied?t("已复制"):t("复制邀请链接")}</button>}
          {room.host?<button className="gold" disabled={!self || busy} onClick={()=>send('start')}>{t("开始游戏")}</button>:<p>{t("等待房主开始")}</p>}
        </footer>
      </section>}
      {!lobby && !me && <p>{t("本局已经开始，请使用选角时的浏览器回到房间。")}</p>}
      {me && <>
        <div className="pocket">
          <button aria-expanded={panel==='actor'} onClick={()=>setPanel(panel==='actor'?undefined:'actor')}>{self?.name} {t("· 角色")}</button>
          <button aria-expanded={panel==='scene'} onClick={()=>setPanel(panel==='scene'?undefined:'scene')}>{me.place} {t("· 现场")}</button>
        </div>
        <div className="desk">
          <aside className={'actor '+(panel==='actor'?'shown':'')}>
            <div className="caption">{t("我的角色")}</div>
            <h2>{self?.name} · {self?.out?t("已出局"):me.condition}</h2>
            <p>{self?.identity}</p>
            {self?.stats && <small>{self.trait}<br/>{t("体魄")} {self.stats.physique}　{t("心智")} {self.stats.mind}　{t("感性")} {self.stats.empathy}</small>}
            <Gauge label={t("生命")} value={me.hp} max={3} tone="hp"/>
            <Gauge label={t("理智")} value={me.san} max={3} tone="san"/>
            <button className="secret" aria-expanded={privateOpen} onClick={()=>setPrivateOpen(!privateOpen)}>{privateOpen?t("收起秘密"):t("查看我的秘密与目标")}</button>
            {privateOpen && <><p>{me.secret}</p><strong>{me.agenda}</strong><p>{me.achieved?t("已达成 ·")+' '+me.achieved:room.ending?t("未达成"):t("进行中")}</p></>}
            <div className="caption divider">{t("随身物品")}</div>{me.inventory.join('、') || t("无")}
            <div className="caption divider">{clock?t("人物"):t("行动顺序")}</div>
            {room.cast.map(a=><div key={a.id} className={a===active?'current':''}>
              {a===active?'▸ ':''}{a.name} · {a.out?t("已出局"):a===self?t("你"):a.human?(a.nickname || (friends?t("房主"):t("玩家"))):'AI'}
              {!clock && !a.out && a.ap!==undefined && <small>{t("先攻")} {a.initiative ?? t("末位")}　{t("行动点")} {a.ap}</small>}
            </div>)}
          </aside>
          <aside className={'scene '+(panel==='scene'?'shown':'')}>
            <div className="caption">{t("当前地点")}</div>
            <h2>{me.place}</h2><p>{me.scene}</p>
            <Gauge label={t("危险")} value={room.danger} max={9} tone="risk"/>
            <div className="caption divider">{t("在场人物")}</div>{me.nearby.join('、') || t("独处")}
            <div className="caption divider">{t("可见物件")}</div>{me.objects.join('、') || t("暂无")}
            <details className="divider"><summary>{t("查看检定规则")}</summary>
              <p>{clock?t("轻微观察用 2 分钟。阅读和发言不耗时，每段 12 分钟可发言一次。"):room.mode==='versus'?t("每轮掷骰排序，每次行动后换人，直到所有人用完行动点。"):t("每轮掷两枚六面骰决定先后。每次行动消耗 1 点，可提前交棒。查看已有信息免费。")}</p>
              <p>{t("有风险时，属性 × 15 加上 0 至 99 的骰值，专长适用加 10，每级危险减 5。达到难度即成功，差 1 到 15 点需付代价，差更多则失败。")}</p>
            </details>

          </aside>
          <section className="paper chronicle">
            <div className="caption">{t("现场见闻　/")}　{me.place}</div>
            <div className="story" aria-live="polite">
              {latest ? memories.slice(first).map((entry,i)=><Memory key={first+i} entry={entry}/>) : <p>{room.opening}</p>}
              {room.ending && <strong>{room.ending}</strong>}
            </div>
            {me.guide && !room.ending && <small>{me.guide}</small>}
            {latest && <details><summary>{t("开场与之前的见闻")}</summary>
              <p>{room.opening}</p>
              {memories.slice(0,first).map((entry,i)=><div key={i}>{clock?'+'+entry.elapsed+' '+t("分钟"):t("回合")+' '+entry.round}<Memory entry={entry}/></div>)}
            </details>}
            <div className="turn divider">
              <h2>{room.ending?t("结局"):clock?(mine?t("你打算怎么做？"):paused?t("已暂停"):t("现场变化中…")):mine?t("轮到你行动"):t("当前行动者 ·")+' '+active?.name}</h2>
              {mine && (clock?<strong>{t("通常耗时")} {Math.min(clock.remaining,clock.cost)} {t("分钟")}</strong>:self?.ap!==undefined && <strong>{t("剩余")} {self.ap} {t("行动点")}</strong>)}
            </div>
            {automatic && <button className="line" disabled={busy && !solo} onClick={()=>{
              if (!paused && solo) pending.current?.abort();
              setError('');setPaused(!paused);
            }}>{paused?t("继续推演"):t("暂停推演")}</button>}
            {(active || clock?.responding) && <>
              {mine && me.canSpeak && <div className="channels">
                <button aria-pressed={!speaking} onClick={()=>setTalk(false)}>{clock?t("采取行动"):t("行动 · 1 点")}</button>
                <button aria-pressed={!!speaking} onClick={()=>setTalk(true)}>{t("现场发言 · 免费一次")}</button>
              </div>}
              {speaking && <>
                <small>{t("同一地点的人会听到原话。试探、威胁或说服请用行动。")}</small>
                <textarea aria-label={t("现场发言")} placeholder={t("说给在场的人听…")} rows={2} maxLength={300} disabled={busy} value={line} onChange={e=>setLine(e.target.value)}/>
                <button className="line" disabled={busy || !line.trim()} onClick={()=>send('say')}>{t("说给在场的人")}</button>
              </>}
              {mine && !speaking && <>
                <textarea aria-label={t("自然语言行动")} placeholder={t("写下你想做的事，或想隐瞒的意图…")} rows={3} maxLength={1600} disabled={busy} value={intent} onChange={e=>setIntent(e.target.value)}/>
                {!clock && room.mode!=='versus' && (self?.ap ?? 0)>1 && <label><input type="checkbox" checked={endTurn} disabled={busy} onChange={e=>setEndTurn(e.target.checked)}/> {t("行动后交棒")}</label>}
              </>}
              {((mine && !speaking) || (active && !active.human && !automatic && !friends)) && <footer>
                {mine && !clock && <button className="line" disabled={busy || !!(friends && offline)} onClick={()=>send('pass')}>{t("结束回合")}</button>}
                <button className="gold" disabled={busy || (mine && !intent.trim())} onClick={()=>send('turn')}>
                  {busy?t("正在推演…"):mine?t("执行行动"):t("推进 AI 回合")}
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
