import type { RoomSetup, RoomView } from '@wax-museum/shared';

const prefix = 'wax.room.';
export function savedRooms(): Array<{id:string;title:string}> {
  return Object.keys(localStorage).filter(k=>k.startsWith(prefix)).flatMap(k=>{
    try {
      const {title}=JSON.parse(localStorage.getItem(k)!);
      return [{id:k.slice(prefix.length),title}];
    } catch {return [];}
  });
}

export async function roomRequest(id:string, body?:RoomSetup | {type:string;revision:number;id?:string;intent?:string;endTurn?:boolean}):Promise<RoomView> {
  const saved = localStorage.getItem(prefix+id);
  const response = await fetch('/api/rooms'+(id?'/'+encodeURIComponent(id):''),{
    method:body?'POST':'GET',
    headers:{'Content-Type':'application/json','x-seat':saved?JSON.parse(saved).token:''},
    body:body?JSON.stringify(body):undefined
  });
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('未连接游戏服务，请检查本机服务是否启动。');
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || '房间请求失败');
  if (data.token) localStorage.setItem(prefix+data.room.id,JSON.stringify({token:data.token,title:data.room.title}));
  return data.room;
}
