import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import {beginRound,play,respond,view,type Room} from '@wax-museum/shared/game';

let saveDir:string;
beforeEach(async()=>{saveDir=await mkdtemp(path.join(os.tmpdir(),'wax-test-'));});
afterEach(async()=>{await rm(saveDir,{recursive:true,force:true});});

const script = {
  title:'极夜',opening:'日落',objective:'守住北站',laws:['没有魔法'],
  tensions:['停电'],facts:[{id:'truth',truth:'塔已失守'}],
  places:[{id:'hall',name:'大厅',scene:'空旷'}],
  cast:['one','two'].map(id=>({id,stats:{physique:2,mind:4,empathy:3},trait:'观星',specialty:'mind',name:id,identity:'来客',secret:'密令'+id,agenda:'计划'+id,condition:'无伤',place:'hall'})),
  items:[{id:'pen',name:'钢笔',at:'hall',state:'完好',hidden:false}]
};
const ruling = {
  kind:'resolve',reason:'暗中成功',outcome:'success',actors:[],scenes:[],
  items:[{...script.items[0],at:'one'}],
  perceptions:[{who:'one',text:'你收起钢笔'},{who:'two',text:'北风刮起'}]
};
const expand = {kind:'expand',cause:'unknown_context',need:'外部站台'};

function pacedRoom(mode:Room['mode']):Room {
  const room:Room={id:'test',host:'local',revision:1,seats:[{id:'one',token:'local'}],
    phase:'playing',mode,limit:mode==='versus'?undefined:1,round:1,events:[],
    clock:mode==='versus'?undefined:{remaining:12,cost:0,responding:false},
    world:structuredClone(script) as Room['world']};
  beginRound(room,()=>0.5);
  return room;
}

it('groups independent reactions, keeps distant events private and settles the deadline',async()=>{
  const room=pacedRoom('survival');
  room.world.places.push({id:'tower',name:'塔',scene:'雪'});
  room.world.cast[1]!.place='tower';
  const model=vi.fn().mockResolvedValueOnce({...ruling,items:[],quick:true,perceptions:ruling.perceptions.slice(0,1)})
    .mockResolvedValueOnce({responses:[{actor:'two',scene:'黑暗',memory:'停电',plan:'躲藏',beliefs:'危险',visible:'灯灭了'}]});
  await play(room,'local','看',model);
  expect(room.clock?.remaining).toBe(10);
  await respond(room,model);
  expect(room.world.places[1]?.scene).toBe('黑暗');
  expect(view(room,'local').me?.memories).toHaveLength(1);
  expect(room.current).toBe('one');
  expect(model).toHaveBeenCalledTimes(2);
  room.clock!.remaining=1;
  await play(room,'local','等',async()=>({...ruling,perceptions:ruling.perceptions.slice(0,1)}));
  expect(room.phase).toBe('ended');
  expect(room.clock?.remaining).toBe(0);
});

it('rotates after each versus action even when both actors have AP left',async()=>{
  const room=pacedRoom('versus');
  room.seats.push({id:'two',token:'guest'});
  await play(room,'local','观察',async()=>({...ruling,items:[]}));
  expect(room.current).toBe('two');
  await play(room,'guest','观察',async()=>({...ruling,items:[]}));
  expect(room.current).toBe('one');
  expect(room.world.cast.map(a=>a.ap)).toEqual([2,2]);
});
const addition = {facts:[],items:[],cast:[],places:[{id:'platform',name:'站台',scene:'雪'}],tensions:[]};

async function lobby(roundCount=1) {
  const model=vi.fn().mockResolvedValueOnce(script);
  const api=request(createApp({saveDir,roomModel:model,randomSource:()=>0.5}).app);
  const created=await api.post('/api/rooms').send({prompt:'极夜',playerCount:2,roundCount,storyGameMode:'survival'}).expect(201);
  const url='/api/rooms/'+created.body.room.id;
  const host=created.body.token;
  const post=(token:string,revision:number,type:string,extra={})=>api.post(url).set('x-seat',token).send({type,revision,endTurn:true,...extra});
  const read=(token:string)=>api.get(url).set('x-seat',token);
  const selected=await post(host,0,'seat',{id:'one'}).expect(200);
  expect(selected.text).not.toContain('密令');
  return {model,post,host,url,read};
}

it('reserves seats, isolates perspectives, serializes submissions and restores the final result',async()=>{
  const {model,host,url,post,read}=await lobby();
  await post('',1,'seat',{id:'one'}).expect(400);
  const guest=(await post('',1,'seat',{id:'two'}).expect(200)).body.token;
  await post(guest,2,'start').expect(400);
  await post(host,2,'start').expect(200);
  await post(guest,3,'turn',{intent:'抢先'}).expect(400);
  model.mockResolvedValueOnce(ruling);
  const submit=()=>post(host,3,'turn',{intent:'悄悄拿笔'});
  const results=await Promise.all([submit(),submit()]);
  expect(results.map(r=>r.status).sort()).toEqual([200,409]);
  expect(model).toHaveBeenCalledTimes(2);
  const other=await read(guest);
  expect(other.text).toContain('北风刮起');
  expect(other.text).not.toMatch(/悄悄拿笔|密令one|收起钢笔|暗中成功|塔已失守/);
  expect((await read('')).body.room.me).toBeUndefined();
  model.mockResolvedValueOnce({...ruling,items:[]});
  await post(guest,4,'turn',{intent:'等候'}).expect(200);
  const fresh=await request(createApp({saveDir,roomModel:model,randomSource:()=>0.5}).app).get(url).set('x-seat',host);
  expect(fresh.body.room.phase).toBe('ended');
  expect(fresh.body.room.me.inventory).toEqual(['钢笔 · 完好']);
  await post(host,5,'turn',{intent:'继续'}).expect(400);
});

it('uses one on-demand extension, keeps the original intent, and gives AI only its own observations',async()=>{
  const {model,host,post}=await lobby();
  await post(host,1,'start');
  model.mockResolvedValueOnce(expand).mockResolvedValueOnce(addition)
    .mockResolvedValueOnce({...ruling,actors:[{id:'one',place:'platform'}]});
  const result=await post(host,2,'turn',{intent:'出门'}).expect(200);
  expect(result.body.room.me.place).toBe('站台');
  expect(model.mock.calls.map(c=>c[0])).toEqual(['writer','director','extension','director']);
  expect(model.mock.calls[3]![1].intent).toEqual('出门');
  model.mockResolvedValueOnce({intent:'看风向',plan:'找路',beliefs:'外面有风',endTurn:true}).mockResolvedValueOnce({...ruling,items:[],perceptions:[{who:'two',text:'风停了'}]});
  await post(host,3,'turn',{intent:''}).expect(200);
  const input=JSON.stringify(model.mock.calls[4]![1]);
  expect(input).toContain('密令two');
  expect(input).not.toMatch(/密令one|收起钢笔|塔已失守|暗中成功/);
});

it('rolls back invalid expansion, repeated expansion and invalid adjudication before retry',async()=>{
  const {model,host,post,read}=await lobby();
  await post(host,1,'start');
  const turn=()=>post(host,2,'turn',{intent:'离开'});
  model.mockResolvedValueOnce(expand).mockResolvedValueOnce({...addition,facts:[{id:'truth',truth:'改写'}]});
  await turn().expect(400);
  model.mockResolvedValueOnce(expand).mockResolvedValueOnce(addition).mockResolvedValueOnce(expand);
  await turn().expect(400);
  model.mockResolvedValueOnce({...ruling,actors:[{id:'one',place:'platform'}]});
  await turn().expect(400);
  model.mockRejectedValueOnce(new Error('服务中断'));
  await turn().expect(400);
  expect((await read(host)).body.room).toMatchObject({revision:2,current:'one',me:{inventory:[],memories:[]}});
  model.mockResolvedValueOnce(ruling);
  await turn().expect(200);
});

const check={kind:'check',skill:'mind',difficulty:130,applies:true,reason:'暗处辨认'};

it('locks difficulty before rolling, keeps receipts private and lets people yield remaining AP',async()=>{
  const {model,host,post,read}=await lobby(2);
  const guest=(await post('',1,'seat',{id:'two'})).body.token;
  const start=await post(host,2,'start').expect(200);
  expect(start.body.room.cast[0]).toMatchObject({initiative:8,ap:3});
  await post(guest,3,'pass').expect(400);
  const act=()=>post(host,3,'turn',{intent:'观星',endTurn:false});
  model.mockResolvedValueOnce(check).mockResolvedValueOnce(ruling);
  await act().expect(400);
  expect((await read(host)).body.room.revision).toBe(3);
  model.mockResolvedValueOnce(check).mockResolvedValueOnce({...ruling,outcome:'cost',dangerDelta:1,
    actors:[{id:'one',hpDelta:-1,sanDelta:-1}]});
  const result=await act().expect(200);
  const room=result.body.room;
  expect(room.current).toBe('one');
  expect(room.cast[0].ap).toBe(2);
  expect(room.me).toMatchObject({hp:2,san:2});
  expect(room.me.memories[0].check).toMatchObject({score:120,roll:50,tier:'cost',bonus:10,difficulty:130});
  expect((await read(guest)).text).not.toMatch(/观星","check|暗处辨认|difficulty/);
  await post(host,4,'pass').expect(200);
  const next=await post(guest,5,'pass').expect(200);
  expect(next.body.room).toMatchObject({round:2,current:'one',danger:1});
  expect(next.body.room.cast[0].ap).toBe(3);
});

it('keeps speech local, verbatim and separate from verified facts and transfers',async()=>{
  const {model,host,post,read}=await lobby(2);
  const guest=(await post('',1,'seat',{id:'two'})).body.token;
  await post(host,2,'start').expect(200);
  const line='我已经拿走钢笔了。';
  await post(guest,3,'say',{intent:line}).expect(200);
  await post(guest,4,'say',{intent:line}).expect(400);
  const snapshot=(await read(host)).body.room;
  expect(snapshot.me.memories[0].text).toContain(line);
  expect(snapshot.me.objects).toEqual(['钢笔 · 完好']);
  expect(snapshot.cast[1].ap).toBe(3);
  expect(model).toHaveBeenCalledTimes(1);
  model.mockResolvedValueOnce(ruling);
  await post(host,4,'turn',{intent:'拿笔'}).expect(200);
  model.mockResolvedValueOnce({...ruling,items:[{...script.items[0],at:'two'}]});
  await post(guest,5,'turn',{intent:'要求对方给我笔'}).expect(400);
  expect((await read(host)).body.room.me.inventory).toEqual(['钢笔 · 完好']);
});

it('retains only the AI actor’s own beliefs across rounds and excludes them from director history',async()=>{
  const {model,host,post,read}=await lobby(2);
  await post(host,1,'start');
  await post(host,2,'pass');
  const notes={plan:'去山顶',beliefs:'怀疑有内应'};
  model.mockResolvedValueOnce({...notes,say:'晚安',endTurn:true});
  await post(host,3,'turn',{intent:''}).expect(200);
  expect((await read(host)).text).not.toContain(notes.plan);
  await post(host,4,'pass');
  model.mockResolvedValueOnce({...notes,intent:'抬头',endTurn:true}).mockResolvedValueOnce({...ruling,items:[]});
  await post(host,5,'turn',{intent:''}).expect(200);
  expect(model.mock.calls[2]![1].previous).toEqual(notes);
  expect(JSON.stringify(model.mock.calls[3]![1])).not.toContain(notes.beliefs);
});

it('does not transmit ordinary speech or a director perception across separate locations',async()=>{
  const {model,host,post,read}=await lobby(2);
  const guest=(await post('',1,'seat',{id:'two'})).body.token;
  await post(host,2,'start');
  model.mockResolvedValueOnce(expand).mockResolvedValueOnce(addition)
    .mockResolvedValueOnce({...ruling,actors:[{id:'one',place:'platform'}]});
  await post(host,3,'turn',{intent:'出门'}).expect(200);
  await post(host,4,'say',{intent:'无人能听见'}).expect(200);
  expect((await read(guest)).text).not.toContain('无人能听见');
  model.mockResolvedValueOnce({...ruling,items:[]});
  await post(guest,5,'turn',{intent:'检查角落'}).expect(400);
});
