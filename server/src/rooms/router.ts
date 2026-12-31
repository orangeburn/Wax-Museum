import express from 'express';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { ask, callModel, type Model } from './model.js';
import { beginRound, pass, speak, play, verify, view, type Room } from './world.js';

const setup = z.object({
  locale:z.enum(['zh-CN','zh-TW','en']).default('zh-CN'),
  prompt:z.string().trim().min(1).max(4000),
  playerCount:z.number().int().min(2).max(6),
  storyGameMode:z.enum(['survival','puzzle','versus']),
  roundCount:z.number().int().min(1).max(50).default(8)
});
const command = z.discriminatedUnion('type',[
  z.object({type:z.literal('seat'),id:z.string().max(48)}),
  z.object({type:z.literal('start')}),
  z.object({type:z.literal('say'),intent:z.string().trim().min(1).max(300)}),
  z.object({type:z.literal('pass')}),
  z.object({type:z.literal('turn'),endTurn:z.boolean().default(false),intent:z.string().trim().max(1600)})
]);

export function roomRouter(directory:string, model:Model=callModel, random = Math.random) {
  const router = express.Router();
  const busy = new Set<string>();
  const file = (id:string)=>path.join(directory,z.string().uuid().parse(id)+'.json');
  async function save(room: Room) {
    await mkdir(directory,{recursive:true});
    const target = file(room.id);
    await writeFile(target+'.tmp',JSON.stringify(room),{mode:0o600});
    await rename(target+'.tmp',target);
  }
  async function read(id:string):Promise<Room> {
    const raw = await readFile(file(id),'utf8').catch(()=>{throw new Error('无法读取房间，请检查邀请链接');});
    return JSON.parse(raw);
  }
  router.use((req,res,next)=>{
    res.set('Cache-Control','no-store');
    if (process.env.WAX_PROVIDER==='codex' && (
      !['localhost','127.0.0.1','[::1]'].includes(req.hostname) ||
      (req.headers.origin && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.origin)) ||
      (req.method==='POST' && !req.is('application/json'))
    )) {
      res.sendStatus(403);
      return;
    }
    next();
  });
  router.post('/',async(req,res)=>{
    const data = setup.parse(req.body);
    const limit = data.storyGameMode==='versus'?undefined:data.roundCount;
    const world = await ask((role,input)=>model(role,input,data.locale),'writer',{...data,roundCount:limit});
    verify(world);
    if (world.cast.length!==data.playerCount) throw new Error('编剧生成的角色数不符，请重新生成');
    const room:Room = {id:randomUUID(),revision:0,phase:'lobby',round:1,mode:data.storyGameMode,
      locale:data.locale,host:randomUUID(),seats:[],limit,world,events:[]};
    await save(room);
    res.status(201).json({token:room.host,room:view(room,room.host)});
  });
  router.get('/:id',async(req,res)=>{
    const room = await read(req.params.id);
    res.json({room:view(room,req.get('x-seat') || '')});
  });
  router.post('/:id',async(req,res)=>{
    const id = req.params.id;
    if (busy.has(id)) {
      res.status(409).json({message:'房间正在处理其他操作，请稍后再试'});
      return;
    }
    busy.add(id);
    try {
      const room = await read(id);
      if (room.revision!==req.body.revision) {
        res.status(409).json({message:'房间已更新，请确认当前状态'});
        return;
      }
      let token = req.get('x-seat') || '';
      const seat = room.seats.find(s=>s.token===token);
      const action = command.parse(req.body);
      if (action.type==='seat') {
        if (room.phase!=='lobby' || !room.world.cast.some(a=>a.id===action.id)
          || room.seats.some(s=>s.id===action.id)) throw new Error('该角色不可选择');
        if (seat) seat.id=action.id;
        else {
          if (token!==room.host) token=randomUUID();
          room.seats.push({id:action.id,token});
        }
      } else if (action.type==='start') {
        if (room.phase!=='lobby' || token!==room.host || !seat) throw new Error('请房主先选角再开始');
        room.phase='playing';
        beginRound(room,random);
      } else if (action.type==='say') {
        speak(room,token,action.intent);
      } else if (action.type==='pass') {
        pass(room,token,random);
      } else {
        if (!seat) throw new Error('请使用选角时的浏览器进入');
        await play(room,token,action.intent,(role,input)=>model(role,input,room.locale),random,action.endTurn);
      }
      room.revision++;
      await save(room);
      res.json({token,room:view(room,token)});
    } finally {
      busy.delete(id);
    }
  });
  return router;
}
