import {t} from './i18n';
import {minutesPerRound} from '@wax-museum/shared';
import type {RoomSetup,RoomView} from '@wax-museum/shared';
import type {Model,Room} from '@wax-museum/shared/game';
import {requestLlmObject} from './api';
import {language} from './i18n';

export type Command = {type:string;revision:number;id?:string;intent?:string;endTurn?:boolean;signal?:AbortSignal};
export const soloPrefix='wax.solo.';

async function runSoloGame(id:string, body?:RoomSetup|Command):Promise<RoomView> {
  const {ask,beginRound,instructionFor,pass,play,respond,speak,verify,view}=await import('@wax-museum/shared/game');
  const key=soloPrefix+id;
  const snapshot=localStorage.getItem(key);
  let room:Room;
  const signal=body && 'type' in body ? body.signal : undefined;
  const model:Model=(role,input)=>requestLlmObject(instructionFor(role,room.locale),input,room.locale,signal);
  if (body && 'prompt' in body) {
    const locale=language();
    const limit=body.storyGameMode==='versus'?undefined:body.roundCount ?? 8;
    const world=await ask((role,input)=>requestLlmObject(instructionFor(role,locale),input,locale),
      'writer',{...body,roundCount:undefined,durationMinutes:limit && limit*minutesPerRound});
    verify(world);
    if (world.cast.length!==body.playerCount) throw new Error(t("编剧生成的角色数不符，请重新生成"));
    room={id:'solo-'+crypto.randomUUID(),host:'local',locale,revision:0,phase:'lobby',
      mode:body.storyGameMode,limit,round:1,world,events:[],seats:[]};
  } else {
    if (!snapshot) throw new Error(t("此浏览器中没有这个存档。"));
    room=JSON.parse(snapshot);
    if (!body) return view(room,room.host);
    if (body.revision!==room.revision) throw new Error(t("存档已更新，请刷新页面。"));
    if (body.type==='seat' && room.phase==='lobby' && room.world.cast.some(a=>a.id===body.id)) {
      room.seats=[{id:body.id!,token:room.host}];
    } else if (body.type==='start' && room.phase==='lobby' && room.seats.length) {
      room.phase='playing';
      if (room.mode!=='versus' && room.limit)
        room.clock={remaining:room.limit*minutesPerRound,cost:0,responding:false};
      beginRound(room);
    } else if (body.type==='respond') {
      await respond(room,model);
    } else if (body.type==='say' && body.intent?.trim()) {
      speak(room,room.host,body.intent.trim());
    } else if (body.type==='pass') {
      pass(room,room.host);
    } else if (body.type==='turn') {
      await play(room,room.host,body.intent?.trim() ?? '',model,Math.random,body.endTurn);
    } else throw new Error(t("当前不能行动"));
    signal?.throwIfAborted();
    room.revision++;
    if (localStorage.getItem(key)!==snapshot) throw new Error(t("存档已更新，请刷新页面。"));
  }
  const result=view(room,room.host);
  try { localStorage.setItem(soloPrefix+room.id,JSON.stringify(room)); }
  catch { throw new Error(t("本机存储空间不足，未保存本次操作。")); }
  return result;
}

export async function soloGame(id:string, body?:RoomSetup|Command) {
  try {
    return await runSoloGame(id,body);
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
