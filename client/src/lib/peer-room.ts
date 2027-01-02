import type {DataConnection, Peer} from 'peerjs';
import type {RoomView} from '@wax-museum/shared';
import {soloGame,soloPrefix,type Command,type Guest} from './solo';
import {t} from './i18n';
import {friendWire} from './friend-wire';
import {configured,listen} from './relay';

const key=(id:string)=>'wax.room.'+id;
export function identity(id:string):Guest | 'host' | null {
  if (localStorage.getItem(soloPrefix+id)) return 'host';
  return JSON.parse(localStorage.getItem(key(id)) ?? 'null');
}

export function join(id:string,name:string) {
  const guest={token:crypto.randomUUID(),name:name.trim()};
  localStorage.setItem(key(id),JSON.stringify({...guest,title:id}));
  return guest;
}

// Construct commands explicitly. Never forward arbitrary fields to the story generator.
export function guestCommand(data:unknown):Command {
  const {type,revision,id,intent,endTurn}=data as Command;
  if (!['seat','say','turn','pass'].includes(type) || !Number.isSafeInteger(revision)
    || (type==='seat' && typeof id!=='string')
    || (['say','turn'].includes(type) && (typeof intent!=='string' || !intent.trim() ||
      intent.length>(type==='say'?300:1600)))) throw new Error(t('当前不能行动'));
  return {type,revision,id,intent,endTurn:endTurn===true};
}

type Route=DataConnection|'relay';
type Client={guest:Guest;route:Route;last:number;address?:string;revision?:number};
type Reply={room?:RoomView;reply?:string;failed?:string};

export function connectRoom(id:string,user:Guest|'host',update:(room:RoomView)=>void,status:(s:string)=>void) {
  const host=user==='host';
  let wire=friendWire(id,host);
  const signal=wire?.signal??id;
  let peer:Peer|undefined, link:DataConnection|undefined, relay:ReturnType<typeof listen>|undefined;
  let stopped=false,busy=false,direct=false,ready=false,connected=false;
  let revision=-1;
  let retry:number,watchdog:number,hello:number;
  let pending:{request:string;action:Command;resolve:(v:RoomView)=>void;reject:(e:Error)=>void;timer:number}|undefined;
  const clients=new Map<string|DataConnection,Client>();
  const results=new Map<string,Promise<boolean>>();
  const lost=()=>t('连接中断，正在重连。请确认房主已打开房间。');

  function send(route:Route,data:unknown,address?:string) {
    const packet=wire?wire.seal(data,address):data;
    if (route==='relay') relay?.send(packet as object);
    else if (route.open) route.send(packet);
  }
  async function push(client:Client,reply?:string) {
    const room=await soloGame(id,undefined,client.guest);
    client.revision=room.revision;
    if (!stopped) send(client.route,{room,reply},client.address);
  }
  async function commit(command:Command,guest?:Guest) {
    if (busy) throw new Error(t('正在推演…'));
    busy=true;
    try {
      const room=await soloGame(id,command,guest);
      if (!stopped) {
        if (guest) update(await soloGame(id));
        for (const client of clients.values()) {
          if (guest?.token!==client.guest.token) void push(client).catch(()=>{});
        }
      }
      return room;
    } finally {busy=false;}
  }
  async function receive(route:Route,packet:unknown) {
    const msg=wire?.read(packet);
    if (wire && !msg) return;
    const data=wire?msg!.data:packet;
    const address=msg?.from;
    const index=address??route;
    if (index==='relay') return;
    let client=clients.get(index);
    if (data?.token!==undefined || !client) {
      const {token,name}=data??{};
      if (typeof token!=='string' || !/^[a-f0-9-]{36}$/.test(token) ||
          typeof name!=='string' || !name.trim() || name.length>24) return;
      for (const [k,old] of clients) if (old.guest.token===token) clients.delete(k);
      if (clients.size>=32) return;
      client={guest:{token,name},route,address,last:Date.now()};
      clients.set(index,client);
      return push(client).catch(()=>clients.delete(index));
    }
    if (client.route!==route) return;
    client.last=Date.now();
    if (data==='ping') return send(route,'pong',address);
    if (route==='relay' && data?.ping!==undefined) {
      if (data.ping!==client.revision) return push(client).catch(()=>clients.delete(index));
      return send(route,'pong',address);
    }
    const request=wire?data?.request:'legacy';
    if (typeof request!=='string' || request.length>64) return;
    const key=client.guest.token+':'+request;
    try {
      // A retry can arrive on another connection while the model is still running.
      let result=wire && results.get(key);
      if (!result) {
        result=commit(guestCommand(wire?data.action:data),client.guest).then(()=>true,()=>false);
        if (wire) {
          results.set(key,result);
          if (results.size>128) results.delete(results.keys().next().value!);
        }
      }
      if (await result) return await push(client,request);
    } catch { /* Never return local or model errors to guests. */ }
    if (!stopped) send(route,{failed:request},address);
  }

  function finish(room?:RoomView) {
    if (!pending) return;
    clearTimeout(pending.timer);
    if (room) pending.resolve(room);
    else pending.reject(new Error(t('操作未完成，请确认回合和房间状态后重试。')));
    pending=undefined;
  }
  function transmit() {
    if (connected && pending) send(link??'relay',wire?{request:pending.request,action:pending.action}:pending.action);
  }
  function watch(delay:number) {
    clearTimeout(watchdog);
    watchdog=window.setTimeout(fail,delay);
  }
  function answer(packet:unknown) {
    if (user==='host') return;
    const data=wire?wire.read(packet)?.data:packet;
    if (data==='pong') {if (connected) watch(24000);return;}
    const {room,reply,failed}=(data??{}) as Reply;
    if (failed && (!wire || failed===pending?.request)) return finish();
    if (room?.id!==id || room.host) return;
    clearInterval(hello);
    watch(24000);
    const first=!connected;
    connected=true;
    revision=room.revision;
    status('');
    update(room);
    if (reply && (!wire || reply===pending?.request)) finish(room);
    if (first) {
      localStorage.setItem(key(id),JSON.stringify({token:user.token,name:user.name,title:room.title}));
      transmit();
    }
  }
  function subscribe() {
    if (!configured || !wire || relay) return;
    relay=listen(signal,packet=>host?void receive('relay',packet):answer(packet),ok=>{
      ready=ok;
      if (host) {
        if (ok || direct) status('');
        else if (!peer) status(lost());
        return;
      }
      if (!ok) return fail();
      const greet=()=>send('relay',user);
      greet();
      hello=window.setInterval(greet,2500);
    });
  }
  function dropPeer() {
    clearTimeout(retry);
    clearTimeout(watchdog);
    const old=peer;
    peer=link=undefined;
    direct=false;
    old?.destroy();
  }
  function fail() {
    if (stopped) return;
    dropPeer();
    if (!host) {
      connected=false;
      clearInterval(hello);
      if (configured && wire && !relay) {
        wire=friendWire(id,false);
        status(lost());
        subscribe();
        watch(14000);
        return;
      }
      relay?.close();
      relay=undefined;
      ready=false;
      wire=friendWire(id,false);
      if (!configured || !wire) finish();
    }
    if (!ready) status(lost());
    retry=window.setTimeout(()=>void open().catch(fail),3000);
  }

  async function open() {
    const {Peer}=await import('peerjs');
    if (stopped) return;
    const p=peer=host?new Peer(signal):new Peer();
    watch(configured && wire?8000:30000);
    p.on('connection',c=>{
      if (!host || peer!==p) return c.close();
      c.on('close',()=>{for (const [k,v] of clients) if (v.route===c) clients.delete(k);});
      c.on('error',()=>c.close());
      c.on('data',packet=>{if (peer===p) void receive(c,packet);});
    });
    p.on('error',e=>{
      if (peer!==p || (host && (e.type==='webrtc' || e.type==='peer-unavailable'))) return;
      if (p.disconnected && !p.destroyed && p.id && (host || connected)) return;
      fail();
    });
    p.on('disconnected',()=>{
      if (peer!==p) return;
      if (!host && !connected) return fail();
      if (host) direct=false;
      retry=window.setTimeout(()=>{
        if (peer!==p || !p.disconnected) return;
        if (p.destroyed || !p.id) return fail();
        try {p.reconnect();} catch {fail();}
      },3000);
    });
    p.on('open',()=>{
      if (peer!==p) return;
      if (host) {
        clearTimeout(watchdog);
        direct=true;
        status('');
        return;
      }
      if (link) return;
      const c=link=p.connect(signal,{reliable:true});
      const closed=()=>{if (link===c) fail();};
      c.on('close',closed);
      c.on('error',closed);
      c.on('open',()=>{if (link===c) send(c,user);});
      c.on('data',data=>{if (link===c) answer(data);});
    });
  }
  const pulse=window.setInterval(()=>{
    if (connected) {
      if (link) send(link,'ping');
      else {
        send('relay',{ping:revision});
        if (pending) transmit();
      }
    }
    for (const [k,v] of clients) if (v.route==='relay' && Date.now()-v.last>60000) clients.delete(k);
  },8000);
  status(t('正在连接好友房间…'));
  if (host) {
    void soloGame(id).then(room=>{if (!stopped) update(room);}).catch(e=>status(e.message));
    subscribe();
  }
  void open().catch(fail);
  return {
    async send(command:Command) {
      if (host) return commit(command);
      if (!connected || pending) throw new Error(lost());
      const action=guestCommand(command);
      return new Promise<RoomView>((resolve,reject)=>{
        pending={request:crypto.randomUUID(),action,resolve,reject,timer:window.setTimeout(()=>finish(),190000)};
        transmit();
      });
    },
    close(){
      stopped=true;
      clearInterval(pulse);
      clearInterval(hello);
      dropPeer();
      relay?.close();
      clients.clear();
      finish();
    }
  };
}
