import type {DataConnection, Peer} from 'peerjs';
import type {RoomView} from '@wax-museum/shared';
import {soloGame,soloPrefix,type Command,type Guest} from './solo';
import {t} from './i18n';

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

export function connectRoom(id:string,user:Guest|'host',update:(room:RoomView)=>void,status:(s:string)=>void) {
  let peer:Peer | undefined, link:DataConnection | undefined;
  let stopped=false, busy=false;
  let retry:number, watchdog:number, pulse:number;
  let pending:{resolve:(v:RoomView)=>void;reject:(e:Error)=>void} | undefined;
  const clients=new Map<DataConnection,Guest>();
  const lost=()=>t('连接中断，正在重连。请确认房主已打开房间。');

  function cleanup() {
    clearTimeout(retry);
    clearTimeout(watchdog);
    clearInterval(pulse);
    link=undefined;
    clients.clear();
    const old=peer;
    peer=undefined;
    old?.destroy();
    pending?.reject(new Error(lost()));
    pending=undefined;
  }
  function restart() {
    cleanup();
    if (stopped) return;
    status(lost());
    retry=window.setTimeout(()=>void open().catch(restart),3000);
  }
  async function push(c:DataConnection,guest:Guest,reply?:boolean) {
    const room=await soloGame(id,undefined,guest);
    if (c.open) c.send({room,reply});
  }
  async function commit(command:Command,source?:DataConnection) {
    if (busy) throw new Error(t('正在推演…'));
    busy=true;
    try {
      const room=await soloGame(id,command,source?clients.get(source):undefined);
      if (!stopped) {
        if (source) update(await soloGame(id));
        for (const [c,guest] of clients) void push(c,guest,c===source).catch(()=>c.close());
      }
      return room;
    } finally {busy=false;}
  }
  function receive(c:DataConnection) {
    c.on('close',()=>clients.delete(c));
    c.on('error',()=>c.close());
    c.on('data',async data=>{
      if (!clients.has(c)) {
        const {token,name}=(data ?? {}) as Guest;
        if (typeof token!=='string' || !/^[a-f0-9-]{36}$/.test(token) ||
          typeof name!=='string' || !name.trim() || name.length>24) {c.close();return;}
        const guest={token,name};
        clients.set(c,guest);
        return push(c,guest).catch(()=>c.close());
      }
      if (data==='ping') {c.send('pong');return;}
      try {await commit(guestCommand(data),c);}
      catch {if (c.open) c.send({failed:true});}
    });
  }
  function watch() {
    clearTimeout(watchdog);
    watchdog=window.setTimeout(restart,30000);
  }
  async function open() {
    const {Peer}=await import('peerjs');
    if (stopped) return;
    const p=peer=user==='host'?new Peer(id):new Peer();
    watch();
    p.on('connection',c=>user==='host'?receive(c):c.close());
    p.on('error',e=>{
      if (peer!==p || e.type==='webrtc') return;
      if (p.disconnected && !p.destroyed && p.id) return;
      restart();
    });
    p.on('disconnected',()=>{
      if (peer!==p) return;
      if (user!=='host' && !link?.open) return restart();
      const reconnect=()=>{
        if (peer!==p || !p.disconnected) return;
        if (p.destroyed || !p.id) return restart();
        p.reconnect();
      };
      retry=window.setTimeout(reconnect,3000);
    });
    p.on('open',()=>{
      if (peer!==p) return;
      clearTimeout(watchdog);
      if (user==='host') {status('');return;}
      watch();
      if (link) return;
      const c=link=p.connect(id,{reliable:true});
      const closed=()=>{if (link===c) restart();};
      c.on('close',closed);
      c.on('error',closed);
      c.on('open',()=>{
        // Keep the seat credential off the signaling server.
        c.send({token:user.token,name:user.name});
        pulse=window.setInterval(()=>{if(c.open)c.send('ping');},7000);
      });
      c.on('data',data=>{
        if (link!==c) return;
        watch();
        if (data==='pong') return;
        const {room,reply,failed}=data as {room?:RoomView;reply?:boolean;failed?:boolean};
        if (failed) {
          pending?.reject(new Error(t('操作未完成，请确认回合和房间状态后重试。')));
          pending=undefined;
        } else if (room?.id===id && !room.host) {
          status('');
          update(room);
          if (reply) {pending?.resolve(room);pending=undefined;}
          localStorage.setItem(key(id),JSON.stringify({token:user.token,name:user.name,title:room.title}));
        }
      });
    });
  }
  if (user==='host') void soloGame(id).then(update).catch(e=>status(e.message));
  status(t('正在连接好友房间…'));
  void open().catch(restart);
  return {
    async send(command:Command) {
      if (user==='host') return commit(command);
      if (!link?.open || pending) throw new Error(lost());
      const c=link, action=guestCommand(command);
      return new Promise<RoomView>((resolve,reject)=>{
        pending={resolve,reject};
        c.send(action);
      });
    },
    close(){stopped=true;cleanup();}
  };
}
