import assert from 'node:assert/strict';

export async function network(host,guest,mode) {
  const peers=new Map(), listeners=new Set(), frames=[];
  const counts=[0,0], acks=[0,0], joins=[0,0];
  for (const [i,page] of [host,guest].entries()) {
    await page.route('https://0.peerjs.com/**',r=>r.fulfill({body:crypto.randomUUID(),headers:{'Access-Control-Allow-Origin':'*'}}));
    await page.routeWebSocket(/0\.peerjs\.com/,socket=>{
      if (mode==='blocked' || mode==='live') return socket.close();
      const id=new URL(socket.url()).searchParams.get('id');
      peers.set(id,socket);
      socket.onClose(()=>{if (peers.get(id)===socket) peers.delete(id);});
      socket.onMessage(raw=>{
        const msg=JSON.parse(raw);
        if (mode!=='timeout') peers.get(msg.dst)?.send(JSON.stringify({...msg,src:id}));
      });
      setTimeout(()=>socket.send(JSON.stringify({type:'OPEN'})),80);
    });
    await page.addInitScript(()=>{
      const Base=RTCPeerConnection;
      window.RTCPeerConnection=class extends Base {
        constructor() {super({iceServers:[]});window.rtc=this;}
      };
    });
    page.on('websocket',ws=>{
      if (!ws.url().includes('/realtime/v1/')) return;
      const refs=new Set(), joining=new Set();
      ws.on('framesent',({payload})=>{
        const msg=JSON.parse(payload);
        if (msg.event==='phx_join') joining.add(msg.ref);
        if (msg.event==='broadcast') {counts[i]++;refs.add(msg.ref);frames.push(payload);}
      });
      ws.on('framereceived',({payload})=>{
        const msg=JSON.parse(payload);
        if (msg.event!=='phx_reply' || msg.payload.status!=='ok') return;
        if (joining.delete(msg.ref)) joins[i]++;
        if (refs.delete(msg.ref)) acks[i]++;
      });
    });
    if (mode==='live') continue;
    await page.routeWebSocket(/fixture\.supabase\.co/,socket=>{
      if (mode==='down') return socket.close();
      socket.onClose(()=>listeners.delete(socket));
      socket.onMessage(raw=>{
        const msg=JSON.parse(raw);
        if (msg.event==='phx_join') {listeners.add(socket);joins[i]++;}
        if (msg.event==='broadcast') {
          frames.push(raw);
          counts[i]++;
          for (const other of listeners) if (socket!==other) {
            other.send(raw);
            other.send(raw); // replay
          }
          acks[i]++;
        }
        socket.send(JSON.stringify({...msg,event:'phx_reply',payload:{status:'ok',response:{}}}));
      });
    });
  }
  return {
    async cut() {
      assert.equal(joins[1],0);
      await guest.evaluate(()=>window.rtc.close());
    },
    check() {
      if (mode==='down' || mode==='direct') return assert.deepEqual(counts,[0,0]);
      assert.ok(joins[0]>=1 && joins[1]>=(mode==='cut'?1:2),'unexpected relay join count');
      assert.ok(counts.every(n=>n>=2 && n<50),'expected bounded bidirectional traffic');
      assert.ok(acks.every(n=>n>=2),'missing server acknowledgements');
      assert.doesNotMatch(frames.join(''),/Luna|密令|秘密搜索|test-only|北风刮起|发现暗门|token|塔已失守/);
    }
  };
}
