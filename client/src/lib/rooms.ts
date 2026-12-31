import {t} from './i18n';
import {language} from './i18n';
import {soloGame,soloPrefix,type Command} from './solo';
import type { RoomSetup, RoomView } from '@wax-museum/shared';

const prefix = 'wax.room.';
export function savedRooms(): Array<{id:string;title:string}> {
  return Object.keys(localStorage).filter(k=>k.startsWith(prefix)||k.startsWith(soloPrefix)).flatMap(k=>{
    try {
      if (k.startsWith(soloPrefix)) {
        const {id,world}=JSON.parse(localStorage.getItem(k)!);
        return [{id,title:world.title}];
      }
      const {title}=JSON.parse(localStorage.getItem(k)!);
      return [{id:k.slice(prefix.length),title}];
    } catch {return [];}
  });
}

export async function roomRequest(id:string, body?:RoomSetup | Command):Promise<RoomView> {
  if (id.startsWith('solo-')) return soloGame(id,body);
  const saved = localStorage.getItem(prefix+id);
  const response = await fetch('/api/rooms'+(id?'/'+encodeURIComponent(id):''),{
    method:body?'POST':'GET',
    headers:{'Content-Type':'application/json','x-seat':saved?JSON.parse(saved).token:''},
    body:body?JSON.stringify(id?body:{...body,locale:language()}):undefined
  });
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error(t("未连接游戏服务，请检查本机服务是否启动。"));
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || t("房间请求失败"));
  if (data.token) localStorage.setItem(prefix+data.room.id,JSON.stringify({token:data.token,title:data.room.title}));
  return data.room;
}
