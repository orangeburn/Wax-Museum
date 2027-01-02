import {createFriendId} from './friend-wire';
import {t} from './i18n';
import {minutesPerRound} from '@wax-museum/shared';
import type {RoomSetup,RoomView} from '@wax-museum/shared';
import type {Model,Room} from '@wax-museum/shared/game';
import {requestLlmObject} from './api';
import {language} from './i18n';

export type Command = {type:string;revision:number;id?:string;intent?:string;endTurn?:boolean;signal?:AbortSignal};
export const soloPrefix='wax.solo.';

export type Guest={token:string;name:string};
async function runSoloGame(id:string, body?:RoomSetup|Command, guest?:Guest):Promise<RoomView> {
  const {ask,beginRound,instructionFor,pass,play,respond,speak,verify,view}=await import('@wax-museum/shared/game');
  const key=soloPrefix+id;
  const snapshot=localStorage.getItem(key);
  let room:Room & {names?:Record<string,string>};
  const friends=id.startsWith('p2p-');
  function perspective() {
    const result=view(room,guest?.token ?? room.host);
    if (room.names) for (const actor of result.cast) {
      const seat=room.seats.find(s=>s.id===actor.id);
      if (seat) actor.nickname=room.names[seat.token];
    }
    return result;
  }
  const signal=body && 'type' in body ? body.signal : undefined;
  const model:Model=(role,input)=>requestLlmObject(instructionFor(role,room.locale),input,room.locale,signal);
  if (body && 'prompt' in body) {
    const locale=language();
    const limit=body.storyGameMode==='versus'?undefined:body.roundCount ?? 8;
    const world=await ask((role,input)=>requestLlmObject(instructionFor(role,locale),input,locale),
      'writer',friends?{...body,roundCount:limit}:{...body,roundCount:undefined,durationMinutes:limit && limit*minutesPerRound});
    verify(world);
    if (world.cast.length!==body.playerCount) throw new Error(t("编剧生成的角色数不符，请重新生成"));
    room={id:friends?createFriendId():'solo-'+crypto.randomUUID(),host:'local',locale,revision:0,phase:'lobby',
      mode:body.storyGameMode,limit,round:1,world,events:[],seats:[]};
  } else {
    if (!snapshot) throw new Error(t("此浏览器中没有这个存档。"));
    room=JSON.parse(snapshot);
    if (!body) return perspective();
    const token=guest?.token ?? room.host;
    const seat=room.seats.find(s=>s.token===token);
    if (guest && (body.type==='start' || body.type==='respond' ||
      (body.type==='turn' && (!seat || seat.id!==room.current)))) throw new Error(t("当前不能行动"));
    if (body.revision!==room.revision) throw new Error(t("存档已更新，请刷新页面。"));
    if (body.type==='seat' && room.phase==='lobby' && room.world.cast.some(a=>a.id===body.id)) {
      if (room.seats.some(s=>s.id===body.id)) throw new Error(t("已有人选"));
      if (seat) seat.id=body.id!;
      else room.seats.push({id:body.id!,token});
      if (guest) (room.names ??= {})[token]=guest.name;
    } else if (body.type==='start' && room.phase==='lobby' && seat) {
      room.phase='playing';
      if (!friends && room.mode!=='versus' && room.limit)
        room.clock={remaining:room.limit*minutesPerRound,cost:0,responding:false};
      beginRound(room);
    } else if (body.type==='respond') {
      await respond(room,model);
    } else if (body.type==='say' && body.intent?.trim()) {
      speak(room,token,body.intent.trim());
    } else if (body.type==='pass') {
      pass(room,token);
    } else if (body.type==='turn') {
      await play(room,token,body.intent?.trim() ?? '',model,Math.random,body.endTurn);
    } else throw new Error(t("当前不能行动"));
    signal?.throwIfAborted();
    room.revision++;
    if (localStorage.getItem(key)!==snapshot) throw new Error(t("存档已更新，请刷新页面。"));
  }
  const result=perspective();
  try { localStorage.setItem(soloPrefix+room.id,JSON.stringify(room)); }
  catch { throw new Error(t("本机存储空间不足，未保存本次操作。")); }
  return result;
}

export async function soloGame(id:string, body?:RoomSetup|Command, guest?:Guest) {
  try {
    return await runSoloGame(id,body,guest);
  } catch (error) {
    const message=(error as Error).message;
    if (language()==='zh-CN') throw error;
    const translated=message.replace(/AI 玩家|编剧|扩写|导演|返回格式错误|返回内容不是有效 JSON/g,t);
    if (translated===message && /[一-龥]/.test(message) && language()==='en') {
      throw new Error(t('请检查模型返回格式，重试本次操作。'));
    }
    throw new Error(translated);
  }
}
