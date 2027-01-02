import nacl from 'tweetnacl';

const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const bytes=(value:string)=>Uint8Array.from(value.match(/../g)!,v=>parseInt(v,16));
const secret=(id:string)=>'wax.box.'+id;
export function createFriendId() {
  const pair=nacl.box.keyPair();
  const id='p2p-'+crypto.randomUUID()+'-'+hex(pair.publicKey);
  localStorage.setItem(secret(id),hex(pair.secretKey));
  return id;
}

export function friendWire(id:string,host:boolean) {
  const pinned=id.match(/^p2p-[a-f0-9-]{36}-([a-f0-9]{64})$/)?.[1];
  if (!pinned) return;
  const pair=host?nacl.box.keyPair.fromSecretKey(bytes(localStorage.getItem(secret(id))!)):nacl.box.keyPair();
  const own=hex(pair.publicKey);
  const encoder=new TextEncoder(), decoder=new TextDecoder();
  let seq=0;
  const seen=new Map<string,number>();
  return {
    signal:id.slice(0,40),
    seal(data:unknown,to=pinned) {
      const nonce=nacl.randomBytes(24);
      const plain=new Uint8Array(encoder.encode(JSON.stringify({from:own,to,seq:++seq,data})));
      const cipher=nacl.box(plain,nonce,bytes(to),pair.secretKey);
      let body='';
      for (let i=0;i<cipher.length;i+=8192) body+=String.fromCharCode(...cipher.subarray(i,i+8192));
      return {from:own,to,nonce:hex(nonce),body:btoa(body)};
    },
    read(packet:unknown) {
      try {
        const {from,to,nonce,body}=packet as Record<string,string>;
        if (to!==own || !from || from===own || (!host && from!==pinned) ||
          !/^[a-f0-9]{64}$/.test(from) || !nonce || !/^[a-f0-9]{48}$/.test(nonce) ||
          !body || typeof body!=='string' || body.length>2000000) return;
        const remote=bytes(from);
        if (!nacl.scalarMult(pair.secretKey,remote).some(Boolean)) return;
        const plain=nacl.box.open(Uint8Array.from(atob(body),c=>c.charCodeAt(0)),bytes(nonce),remote,pair.secretKey);
        if (!plain) return;
        const msg=JSON.parse(decoder.decode(plain));
        if (msg.from!==from || msg.to!==own || !Number.isSafeInteger(msg.seq) || msg.seq<=(seen.get(from)??0)) return;
        if (seen.size>=128 && !seen.has(from)) seen.delete(seen.keys().next().value!);
        seen.set(from,msg.seq);
        return {from,data:msg.data};
      } catch {return;}
    }
  };
}
