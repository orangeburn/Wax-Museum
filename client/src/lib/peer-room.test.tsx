import {afterEach,expect,it,vi} from 'vitest';
import {guestCommand} from './peer-room';
import {soloGame,soloPrefix} from './solo';

afterEach(()=>{
  localStorage.clear();
  vi.restoreAllMocks();
});

it('limits guest commands to player inputs',()=>{
  const action={type:'say',revision:3,intent:'hello'};
  expect(guestCommand({...action,prompt:'rewrite',token:'local',signal:true})).toEqual({...action,endTurn:false});
  for (const type of ['start','respond','create']) expect(()=>guestCommand({...action,type})).toThrow();
  expect(()=>guestCommand({...action,intent:'a'.repeat(301)})).toThrow();
});

it('locks seats, enforces revisions and restores only the returning player’s view',async()=>{
  vi.spyOn(Math,'random').mockReturnValue(0.5);
  const id='p2p-test',guest={name:'Alice',token:crypto.randomUUID()};
  const world={title:'Snow',places:[{id:'hall',name:'Hall',scene:'Dark'}],items:[],
    cast:['a','b','c'].map(id=>({id,name:id,place:'hall',secret:'secret-'+id}))};
  localStorage.setItem(soloPrefix+id,JSON.stringify({id,host:'local',world,phase:'lobby',round:1,
    mode:'survival',limit:6,revision:0,seats:[],events:[]}));
  await soloGame(id,{type:'seat',id:'a',revision:0});
  await expect(soloGame(id,{type:'seat',id:'b',revision:0},guest)).rejects.toThrow();
  await expect(soloGame(id,{type:'seat',id:'a',revision:1},guest)).rejects.toThrow();
  const lobby=await soloGame(id,{type:'seat',id:'b',revision:1},guest);
  expect(lobby.me).toBeUndefined();
  await expect(soloGame(id,{type:'start',revision:2},guest)).rejects.toThrow();
  const host=await soloGame(id,{type:'start',revision:2});
  expect(host.clock).toBeUndefined();
  expect(host.cast[1]?.nickname).toBe('Alice');
  expect(host.cast[2]?.human).toBe(false);
  await expect(soloGame(id,{type:'turn',intent:'look',revision:3},guest)).rejects.toThrow();
  await soloGame(id,{type:'say',intent:'hello',revision:3},guest);
  const restored=await soloGame(id,undefined,{...guest});
  expect(restored.me?.secret).toBe('secret-b');
  expect(JSON.stringify(restored)).not.toMatch(/secret-a|secret-c/);
  expect((await soloGame(id)).me?.memories[0]?.text).toContain('hello');
  expect((await soloGame(id,undefined,{...guest,token:crypto.randomUUID()})).me).toBeUndefined();
});
