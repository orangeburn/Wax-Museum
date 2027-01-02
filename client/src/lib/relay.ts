import type {RealtimeClient} from '@supabase/realtime-js';

const url=import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/,'');
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const configured=/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) &&
  /^sb_publishable_[A-Za-z0-9_-]+$/.test(key);

export function listen(id:string,receive:(packet:unknown)=>void,state:(ready:boolean)=>void) {
  let client:RealtimeClient|undefined;
  let stopped=false,ready=false;
  let retry:number;
  let send:((payload:object)=>void)|undefined;
  function reset() {
    const old=client;
    client=undefined;
    ready=false;
    clearTimeout(retry);
    void old?.disconnect().catch(()=>{});
    if (!stopped) {
      state(false);
      if (!stopped) retry=window.setTimeout(()=>void open().catch(reset),15000);
    }
  }
  async function open() {
    const {RealtimeClient}=await import('@supabase/realtime-js');
    if (stopped) return;
    const socket=client=new RealtimeClient(url.replace('https:','wss:')+'/realtime/v1',{
      params:{apikey:key},vsn:'1.0.0',timeout:7000
    });
    const channel=socket.channel('wax-'+id,{config:{broadcast:{ack:true,self:false}}});
    send=payload=>{
      if (!ready || !socket.isConnected()) return;
      void channel.send({type:'broadcast',event:'box',payload}).catch(()=> 'error').then(result=>{
        if (socket===client && result!=='ok') reset();
      });
    };
    channel.on('broadcast',{event:'box'},({payload})=>{
      if (socket===client && ready) receive(payload);
    }).subscribe(status=>{
      if (socket!==client) return;
      if (status!=='SUBSCRIBED') return reset();
      ready=true;
      state(true);
    });
  }
  void open().catch(reset);
  return {send:(packet:object)=>send?.(packet),close(){stopped=true;reset();}};
}
