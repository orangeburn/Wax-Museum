import { roundPoints, rollTwoDice, skillCheck } from './checks.js';
import { minutesPerRound } from './room.js';
import type { CheckReceipt } from './room.js';
import type { RoomSetup, RoomView } from './room.js';
import { type Locale, ask, type Model, type Script, type Ruling } from './model.js';

type Actor = Script['cast'][number] & {out?: boolean; achieved?: string; hp?: number; san?: number; ap?: number; initiative?: number};
interface Event {
  elapsed?: number;
  round: number;
  actor: string;
  intent: string;
  roll?: number;
  check?: CheckReceipt;
  speech?: boolean;
  privateNotes?: { plan: string; beliefs: string };
  expansion?: {need: string; added: string[]};
  ruling: Ruling;
}
export interface Room {
  clock?: RoomView['clock'];
  locale?: Locale;
  id: string;
  revision: number;
  host: string;
  seats: Array<{id:string; token:string}>;
  phase: RoomView['phase'];
  mode: RoomSetup['storyGameMode'];
  limit?: number;
  round: number;
  current?: string;
  danger?: number;
  speakers?: string[];
  world: Omit<Script,'cast'> & {cast: Actor[]};
  events: Event[];
  ending?: string;
}

function entities(world: Script) {
  return [...world.cast,...world.places,...world.items,...world.facts];
}

export function verify(world: Script) {
  const all = entities(world);
  if (new Set(all.map(x=>x.id)).size !== all.length) throw new Error('世界中存在重复标识');
  const places = new Set(world.places.map(p=>p.id));
  if (world.cast.some(a=>!places.has(a.place))) throw new Error('角色地点不存在');
  if (world.items.some(i=>!places.has(i.at) && !world.cast.some(a=>a.id===i.at))) throw new Error('物件位置不存在');
}

export function view(room: Room, token: string): RoomView {
  const {world, round, current, mode, limit, ending, id, revision, phase} = room;
  const seat = room.seats.find(s=>s.token===token);
  const actor = world.cast.find(a=>a.id===seat?.id);
  const cast = world.cast.map(a=>({
    stats:a.stats,trait:a.trait,initiative:a.initiative,ap:a.ap,
    id:a.id, name:a.name, identity:a.identity, out:!!a.out, human:room.seats.some(s=>s.id===a.id)
  }));
  const result: RoomView = {clock:room.clock,danger:room.danger,id,revision,phase,round,current,mode,limit,ending,cast,
    title:world.title,opening:world.opening,objective:world.objective,host:room.host===token};
  if (actor && phase !== 'lobby') {
    const place = world.places.find(p=>p.id===actor.place)!;
    const memories = room.events.flatMap(e=>e.ruling.perceptions
      .filter(p=>p.who===actor.id).map(p=>({round:e.round,elapsed:e.elapsed,text:p.text,guide:p.guide,
        ...(e.actor===actor.id && !e.speech ? {intent:e.intent,check:e.check}: {})})));
    const label = (i: Script['items'][number])=>i.name+' · '+i.state;
    result.me = {
      canSpeak:!actor.out && !room.speakers?.includes(actor.id),
      hp:actor.hp, san:actor.san, id:actor.id,secret:actor.secret,agenda:actor.agenda,achieved:actor.achieved,condition:actor.condition,
      place:place.name,scene:place.scene,
      nearby:world.cast.filter(a=>a.id!==actor.id && a.place===actor.place && !a.out).map(a=>a.name),
      inventory:world.items.filter(i=>i.at===actor.id).map(label),
      objects:world.items.filter(i=>i.at===place.id && !i.hidden).map(label),
      memories,guide:memories.at(-1)?.guide
    };
  } else if (actor) {
    // Seats are locked before revealing private information.
    result.mySeat = actor.id;
  }
  return result;
}

function apply(world: Room['world'], actor: Actor, ruling: Ruling, check?: CheckReceipt) {
  const start = actor.place;
  const local = new Set(world.cast.filter(a=>a.place===start).map(a=>a.id));
  const changes = [...ruling.actors,...ruling.items,...ruling.scenes];
  if (new Set(changes.map(c=>c.id)).size!==changes.length) throw new Error('同一实体只能提交一次最终状态');
  const destination = ruling.actors.find(a=>a.id===actor.id)?.place ?? start;
  const seen = new Set<string>();
  for (const p of ruling.perceptions) {
    if (seen.has(p.who) || !world.cast.some(a=>a.id===p.who && !a.out && (local.has(a.id) || a.place===destination))) throw new Error('感知接收者错误');
    seen.add(p.who);
  }
  if (!seen.has(actor.id)) throw new Error('缺少行动者反馈');
  for (const change of ruling.actors) {
    const a = world.cast.find(a=>a.id===change.id);
    if (!a || !local.has(change.id) || a.out || (change.place && change.place!==start && a!==actor))
      throw new Error('无效的角色变化');
    if (change.place && change.place!==start && ruling.outcome==='fail') throw new Error('行动失败时不能完成移动');
    if (change.place) a.place = change.place;
    if (change.condition) a.condition = change.condition;
    a.hp = Math.min(3,Math.max(0,(a.hp ?? 3)+(change.hpDelta ?? 0)));
    a.san = Math.min(3,Math.max(0,(a.san ?? 3)+(change.sanDelta ?? 0)));
    if (change.out || !a.hp) { a.out = true; a.ap=0; }
    if (change.achieved && !a.achieved) {
      if (ruling.outcome==='fail' && a===actor) throw new Error('失败行动不能直接完成个人目标');
      a.achieved = change.achieved;
    }
  }
  const sites = new Set([start,actor.place]);
  for (const change of ruling.scenes) {
    const place = world.places.find(p=>p.id===change.id);
    if (!place || !sites.has(place.id)) throw new Error('不能改写远处场景');
    place.scene = change.scene;
  }
  for (const item of ruling.items) {
    const old = world.items.find(i=>i.id===item.id);
    const reachable = (at:string)=>local.has(at) || sites.has(at);
    if (!reachable(item.at) || (old && (!reachable(old.at) || old.name!==item.name)))
      throw new Error('无效的物件转移');
    if (ruling.outcome==='fail' && item.at===actor.id && old?.at!==actor.id)
      throw new Error('检定失败不能获得物品');
    const owner = old && world.cast.find(a=>a.id===old.at && !a.out && a.id!==actor.id);
    if (owner && item.at!==old.at && (!check || check.tier==='fail'))
      throw new Error('不能代替他人交出物品。请等待对方交付，或对抢夺、偷窃进行检定');
    if (old) Object.assign(old,item);
    else world.items.push(item);
  }
  verify(world);
}

function initialize(a: Actor) {
  // Rooms saved before character sheets were introduced retain their existing identity.
  a.stats ??= {physique:3, mind:3, empathy:3};
  a.hp ??= a.out ? 0 : 3;
  a.san ??= 3;
}

export function beginRound(room: Room, random = Math.random) {
  room.speakers=[];
  room.danger ??= 0;
  for (const a of room.world.cast) {
    initialize(a);
    a.initiative = a.out ? 0 : rollTwoDice(random);
    a.ap = a.out ? 0 : roundPoints(a.stats,a.hp!,a.san!,room.danger);
  }
  if (room.clock) {
    const human=room.world.cast.find(a=>a.id===room.seats[0]!.id)!;
    room.current=human.id;
    room.clock.cost=minutesPerRound / human.ap!;
    return;
  }
  room.world.cast.sort((a,b)=>b.initiative!-a.initiative!);
  room.current=room.world.cast[0]?.id;
}

// One free, verbatim statement per round. Listeners decide their own response.
export function speak(room: Room, token: string, line: string) {
  const seat = room.seats.find(s=>s.token===token);
  say(room,room.world.cast.find(a=>a.id===seat?.id),line);
}

function say(room: Room, speaker: Actor | undefined, line: string) {
  if (room.phase!=='playing' || !speaker || speaker.out || room.speakers?.includes(speaker.id))
    throw new Error('本轮不能再次发言');
  const text = room.locale==='en' ? speaker.name+' said, “'+line+'”' : room.locale==='zh-TW' ? speaker.name+' 說：「'+line+'」' : speaker.name+' 说：“'+line+'”';
  const perceptions = room.world.cast.filter(a=>!a.out && a.place===speaker.place)
    .map(a=>({who:a.id,text}));
  room.events.push({round:room.round,elapsed:elapsed(room),actor:speaker.id,intent:line,speech:true,ruling:{
    kind:'resolve',reason:'发言只证明说过这句话，内容未经证实',outcome:'success',
    perceptions,actors:[],items:[],scenes:[]
  }});
  (room.speakers ??= []).push(speaker.id);
}

export function pass(room: Room, token: string, random = Math.random) {
  if (room.clock) throw new Error('请描述你想做的事');
  const actor=room.world.cast.find(a=>a.id===room.current);
  if (room.phase!=='playing' || !actor || !room.seats.some(s=>s.token===token && s.id===actor.id))
    throw new Error('只能结束自己的行动');
  actor.ap=0;
  advance(room, random);
}

function advance(room: Room, random: () => number, ruling?: Ruling) {
  const cast = room.world.cast;
  const alive = cast.filter(a=>!a.out);
  const current = alive.find(a=>a.id===room.current && (a.ap ?? 0)>0);
  const index=cast.findIndex(a=>a.id===room.current);
  const next = room.mode==='versus'
    ? [...cast.slice(index+1),...cast.slice(0,index+1)].find(a=>!a.out && (a.ap ?? 0)>0)
    : current ?? cast.slice(index+1).find(a=>!a.out);
  const done = room.clock ? room.clock.remaining===0 : room.limit && room.round>=room.limit && !next;
  const phrase = (cn:string,tw:string,en:string)=>room.locale==='en'?en:room.locale==='zh-TW'?tw:cn;
  if (room.mode==='puzzle' && ruling?.conclusion) {
    room.ending = (ruling.conclusion.solved?phrase('解谜成功。','解謎成功。','Mystery solved. '):phrase('解谜失败。','解謎失敗。','Mystery unsolved. '))+ruling.conclusion.evidence;
  } else if (room.clock && !alive.some(a=>a.id===room.seats[0]?.id)) room.ending=phrase('你已出局。','你已出局。','You are out.');
  else if (!alive.length) room.ending=phrase('全员出局。','全員出局。','No survivors.');
  else if (room.mode==='versus' && alive.length===1) room.ending=alive[0]!.name+phrase(' 留到了最后。',' 留到了最後。',' is the last one standing.');
  else if (done) room.ending = room.mode==='survival' ? phrase('幸存者：','倖存者：','Survivors: ')+alive.map(a=>a.name).join(room.locale==='en'?', ':'、') : phrase('时间耗尽，未能破局。','時間耗盡，未能破局。','Time ran out. The mystery remains unsolved.');
  if (room.ending) {
    room.phase='ended';
    room.current=undefined;
  } else if (room.clock) {
    if (alive.length>1) {
      room.clock.responding=true;
      room.current=undefined;
    } else resumeStory(room,random);
  } else {
    if (next) room.current=next.id;
    else { room.round++; beginRound(room, random); }
  }
}

function elapsed(room:Room) {
  return room.clock ? room.limit!*minutesPerRound-room.clock.remaining : undefined;
}

function resumeStory(room:Room, random:()=>number) {
  const clock=room.clock!;
  clock.responding=false;
  room.current=room.seats[0]!.id;
  if (elapsed(room)!>=room.round*minutesPerRound) {
    room.round++;
    beginRound(room,random);
  }
}

// A saved response phase can be retried independently of the player's roll.
export async function respond(room:Room, model:Model, random=Math.random) {
  if (!room.clock?.responding || room.phase!=='playing') throw new Error('当前无需回应');
  const {world,clock}=room;
  const participants=world.cast.filter(a=>!a.out && a.id!==room.seats[0]!.id);
  const roles=participants.map(a=>{
    const me=view({...room,seats:[{id:a.id,token:'actor'}]},'actor').me!;
    const previous=room.events.slice().reverse().find(e=>e.actor===a.id && e.privateNotes)?.privateNotes;
    return {id:a.id,name:a.name,identity:a.identity,placeId:a.place,previous,
      observation:{...me,memories:me.memories.slice(-8)},
      items:world.items.filter(i=>i.at===a.id || (i.at===a.place && !i.hidden))};
  });
  const {responses}=await ask(model,'reactions',{roles,remaining:clock.remaining,
    places:world.places.map(({id,name})=>({id,name})),objective:world.objective,laws:world.laws});
  const acted=new Set<string>();
  for (const r of responses) {
    const a=participants.find(p=>p.id===r.actor);
    if (!a || acted.has(a.id) || [r.move,r.take,r.drop,r.scene].filter(Boolean).length>1)
      throw new Error('角色回应无效');
    acted.add(a.id);
    const item=world.items.find(i=>i.id===(r.take ?? r.drop));
    if ((r.take && (!item || item.hidden || item.at!==a.place)) || (r.drop && item?.at!==a.id))
      throw new Error('无效的物件转移');
    const perceptions=[{who:a.id,text:r.memory}];
    for (const witness of world.cast) {
      if (witness.out || witness===a) continue;
      if (witness.place===a.place && r.visible) perceptions.push({who:witness.id,text:r.visible});
      else if (r.move && witness.place===r.move) perceptions.push({who:witness.id,
        text:a.name+(room.locale==='en'?' arrived.':room.locale==='zh-TW'?' 來到了這裡。':' 来到了这里。')});
    }
    const ruling:Ruling={kind:'resolve',reason:r.memory,outcome:'success',perceptions,
      actors:r.move?[{id:a.id,place:r.move}]:[],scenes:r.scene?[{id:a.place,scene:r.scene}]:[],
      items:item?[{...item,at:r.take?a.id:a.place,hidden:false}]:[]};
    apply(world,a,ruling);
    room.events.push({round:room.round,elapsed:elapsed(room),actor:a.id,intent:r.memory,
      privateNotes:{plan:r.plan,beliefs:r.beliefs},ruling});
  }
  resumeStory(room,random);
}

// The caller owns a private working copy until the complete turn passes validation.
export async function play(room: Room, token: string, intent: string, model: Model, random = Math.random, endTurn=false) {
  const actor = room.world.cast.find(a=>a.id===room.current);
  if (!actor || room.phase!=='playing') throw new Error('当前不能行动');
  for (const a of room.world.cast) initialize(a);
  const seat = room.seats.find(s=>s.id===actor.id);
  let privateNotes: Event['privateNotes'];
  if (seat && (seat.token!==token || !intent.trim())) throw new Error('请等待自己的回合并输入行动');
  if (!seat) {
    if (intent) throw new Error('不能指定 AI 玩家的意图');
    const observation = view({...room,seats:[...room.seats,{id:actor.id,token:'internal'}]},'internal');
    observation.me!.memories = observation.me!.memories.slice(-32);
    const previous = room.events.slice().reverse().find(e=>e.actor===actor.id && e.privateNotes)?.privateNotes;
    const decision = await ask(model,'player',{...observation,previous});
    privateNotes = {plan:decision.plan,beliefs:decision.beliefs};
    endTurn = decision.endTurn;
    if (decision.say) {
      say(room,actor,decision.say);
      room.events.at(-1)!.privateNotes=privateNotes;
      if (endTurn) {
        actor.ap=0;
        advance(room,random);
      }
      return;
    }
    intent=decision.intent!;
  }
  let check: CheckReceipt | undefined;
  const {world,round,mode,limit} = room;
  const context = {world,round,mode,limit,clock:room.clock,actor:actor.id,intent,danger:room.danger ?? 0,
    history:room.events.slice(-12).map(({privateNotes:_,...event})=>event),
    memory:room.events.flatMap(e=>e.ruling.perceptions.filter(p=>p.who===actor.id).map(p=>p.text)).slice(-32)};
  let ruling = await ask(model,'director',{...context,canExpand:true});
  let expansion: Event['expansion'];
  if (ruling.kind==='expand') {
    const extra = await ask(model,'extension',{...context,request:ruling});
    if (world.cast.length+extra.cast.length>8) throw new Error('扩写超出本局角色容量');
    const added = [...extra.facts,...extra.places,...extra.items,...extra.cast].map(x=>x.id);
    if (!added.length && !extra.tensions.length) throw new Error('编剧没有补充内容');
    if (extra.items.some(i=>world.cast.some(a=>a.id===i.at))) throw new Error('扩写不能改变现有背包');
    expansion = {need:ruling.need,added};
    world.facts.push(...extra.facts);
    world.places.push(...extra.places);
    world.items.push(...extra.items);
    for (const addedActor of extra.cast) {
      const a:Actor = addedActor;
      initialize(a);
      a.ap=roundPoints(a.stats,a.hp!,a.san!,room.danger ?? 0);
      world.cast.push(a);
    }
    world.tensions.push(...extra.tensions);
    verify(world);
    ruling = await ask(model,'director',{...context,canExpand:false,expansion});
    if (ruling.kind==='expand') throw new Error('本次扩写仍不足以完成裁决，未扣回合');
  }
  if (ruling.kind==='check') {
    const {skill,difficulty,applies,reason}=ruling;
    const danger=room.danger ?? 0;
    const bonus=applies && actor.specialty===skill ? 10 : 0;
    check={...skillCheck(actor.stats,skill,difficulty,bonus,danger,random),bonus,danger};
    ruling=await ask(model,'director',{...context,canExpand:false,check,reason});
    if (ruling.kind!=='resolve' || ruling.outcome!==check.tier)
      throw new Error('导演裁决偏离检定结果，未扣行动点');
  }
  apply(world,actor,ruling,check);
  room.danger=Math.min(9,Math.max(0,(room.danger ?? 0)+(ruling.dangerDelta ?? 0)));
  if (room.clock) {
    const quick=ruling.quick && !check && !ruling.items.length && !ruling.actors.length && !ruling.scenes.length && !ruling.dangerDelta;
    const cost=quick ? 2 : room.clock.cost;
    room.clock.remaining=Math.max(0,room.clock.remaining-cost);
    actor.ap=actor.out ? 0 : Math.max(0,Math.ceil((round*minutesPerRound-elapsed(room)!)/room.clock.cost));
  } else actor.ap=endTurn ? 0 : Math.max(0,(actor.ap ?? 1)-1);
  room.events.push({round,elapsed:elapsed(room),actor:actor.id,intent,privateNotes,check,expansion,ruling});
  advance(room,random,ruling);
}
