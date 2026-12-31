import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';

describe('app flow', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('plays a local story through the configured API and restores it without a room server', async () => {
    const {soloGame,soloPrefix}=await import('./lib/solo');
    const {saveLlmSettings}=await import('./lib/llm-settings');
    saveLlmSettings({apiKey:'test-token',baseUrl:'https://example.invalid/v1/',model:'test-model'});
    localStorage.setItem('wax.language','en');
    const world={
      title:'Night',opening:'Snow',objective:'Wait',laws:['Cold'],tensions:[],items:[],
      facts:[{id:'truth',truth:'Midnight'}],places:[{id:'hall',name:'Hall',scene:'Lights'}],
      cast:['one','two'].map(id=>({id,name:id,identity:'Guest',secret:'Safe',agenda:'Live',condition:'OK',
        stats:{physique:3,mind:3,empathy:3},trait:'Strong',specialty:'mind',place:'hall'}))
    };
    const ruling={kind:'resolve',reason:'OK',outcome:'success',actors:[],scenes:[],items:[],
      perceptions:[{who:'one',text:'You see snow.'}]};
    const api=vi.fn(async (url:string,init:RequestInit)=>{
      expect(url).toBe('https://example.invalid/v1/chat/completions');
      expect(init.headers).toMatchObject({Authorization:'Bearer test-token'});
      const request=JSON.parse(String(init.body));
      expect(request.model).toBe('test-model');
      expect(request.messages[0].content).toContain('English');
      const response=api.mock.calls.length===1?world:api.mock.calls.length===2?ruling:
        {responses:[{actor:'two',memory:'Cold',plan:'Hide',beliefs:'Dark',visible:'A door opens.'}]};
      return Response.json({choices:[{message:{content:JSON.stringify(response)}}]});
    });
    vi.stubGlobal('fetch',api);
    const random=vi.spyOn(Math,'random').mockReturnValue(0.5);
    try {
      const {id}=await soloGame('',{prompt:'Snow',storyGameMode:'survival',playerCount:2,roundCount:6});
      await soloGame(id,{type:'seat',revision:0,id:'one'});
      await soloGame(id,{type:'start',revision:1});
      await soloGame(id,{type:'turn',revision:2,intent:'Look'});
      expect((await soloGame(id)).me?.memories.at(-1)?.text).toBe('You see snow.');
      expect(localStorage.getItem(soloPrefix+id)).not.toContain('test-token');
      expect(api).toHaveBeenCalledTimes(2);
      expect((await soloGame(id)).clock).toMatchObject({remaining:68,responding:true});
      render(<MemoryRouter initialEntries={['/play/'+id]}><AppRoutes /></MemoryRouter>);
      await userEvent.click(await screen.findByRole('button',{name:'Pause'}));
      await userEvent.type(screen.getByRole('textbox'),'Who is there?');
      await userEvent.click(screen.getByRole('button',{name:'Speak to those present'}));
      expect(await screen.findByText(/one said/)).toBeVisible();
      await userEvent.click(screen.getByRole('button',{name:'Resume'}));
      expect(await screen.findByText('A door opens.',{}, {timeout:4000})).toBeVisible();
      expect(screen.getByText('You see snow.')).toBeVisible();
      expect(screen.queryByText('Hide')).toBeNull();
      expect(await soloGame(id)).toMatchObject({current:'one',clock:{remaining:68,responding:false}});
      expect(api).toHaveBeenCalledTimes(3);
    } finally {random.mockRestore();}
  });

  it('opens a server room when explicitly selected and sends free text without a local action parser', async () => {
    const user = userEvent.setup();
    const cast = [{id:'a',name:'梁月',identity:'守夜人',human:false}];
    const room = {id:'test',revision:0,phase:'lobby',host:true,cast,title:'渡口',round:1};
    const api = vi.fn(async (url: string, init: RequestInit) => {
      if (url==="/health") return Response.json({rooms:true});
      const op = JSON.parse(String(init.body || '{}'));
      if (op.type === 'seat') Object.assign(room,{mySeat:'a',cast:[{...cast[0],human:true}]});
      if (op.type === 'start' || op.type === 'turn') Object.assign(room,{
        phase:'playing',current:'a',me:{id:'a',canSpeak:true,place:'船头',inventory:[],objects:[],nearby:[],
          memories:op.type==='turn'?[{text:'绳结松开了'}]:[]}
      });
      if (op.type) room.revision++;
      return Response.json({room,token:'seat'});
    });
    vi.stubGlobal('fetch',api);
    render(<MemoryRouter initialEntries={['/']}><AppRoutes /></MemoryRouter>);
    await user.click(screen.getByRole('button',{name:'开始新局'}));
    await user.click(await screen.findByLabelText(/联机游戏/));
    await user.type(screen.getByLabelText('故事背景'),'古渡');
    await user.click(screen.getByRole('button',{name:'生成剧本'}));
    await user.click(await screen.findByRole('button',{name:/梁月/}));
    await user.click(screen.getByRole('button',{name:'开始游戏'}));
    await user.type(await screen.findByLabelText('自然语言行动'),'悄悄松开绳结');
    await user.click(screen.getByRole('button',{name:/现场发言/}));
    await user.type(screen.getByLabelText('现场发言'),'有人吗');
    await user.click(screen.getByRole('button',{name:/行动 · 1 点/}));
    expect(screen.getByLabelText('自然语言行动')).toHaveValue('悄悄松开绳结');
    await user.click(screen.getByRole('button',{name:'执行行动'}));
    expect(await screen.findByText('绳结松开了')).toBeInTheDocument();
    expect(api.mock.calls.some(([url,init])=>url==='/api/rooms/test' &&
      JSON.parse(String(init.body || '{}')).intent==='悄悄松开绳结')).toBe(true);
  });

  it('creates a fully local game, plays an action, and lists the browser save', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>
    );

    expect(screen.queryByText('继续旧局')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '旧版单机' }));

    await screen.findByText('设定你的故事。');
    await user.type(screen.getByLabelText('故事背景'), '风雪山庄，4人，逃生/破案');
    await user.selectOptions(screen.getByLabelText('角色数量'), '4');
    await user.click(screen.getByRole('button', { name: '生成剧本' }));

    await screen.findByText('构建故事与角色。');
    await screen.findByRole('button', { name: /工程师/ });
    await user.click(screen.getByRole('button', { name: '进入故事' }));

    expect((await screen.findAllByText('船员舱')).length).toBeGreaterThan(0);
    expect(await screen.findByLabelText('自然语言行动')).toBeInTheDocument();
    await user.type(screen.getByLabelText('自然语言行动'), '查看储物柜');
    await user.click(screen.getByRole('button', { name: '执行行动' }));

    await waitFor(() => {
      const stored = Object.keys(localStorage).find((key) => key.startsWith('wax-museum.session.'));
      expect(stored).toBeTruthy();
      expect(JSON.parse(localStorage.getItem(stored ?? '') ?? '{}').eventLog.length).toBeGreaterThan(1);
    });
    expect(screen.getByText(/秘密目标进行中/)).toBeInTheDocument();
  });

  it('persists saves in localStorage without calling a backend API', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/classic']}>
        <AppRoutes />
      </MemoryRouter>
    );

    await screen.findByText('设定你的故事。');
    await user.type(screen.getByLabelText('故事背景'), '失事潜艇');
    await user.click(screen.getByRole('button', { name: '生成剧本' }));
    await screen.findByText('构建故事与角色。');
    await user.click(await screen.findByRole('button', { name: '进入故事' }));
    await screen.findByLabelText('自然语言行动');

    cleanup();
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>
    );

    await screen.findByText('继续旧局');
    expect(screen.getByRole('button', { name: /失事潜艇|临时故事|工程师/ })).toBeInTheDocument();
  });

  it('uses locally saved LLM settings before falling back to template generation', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        model?: string;
        messages?: Array<{ role?: string; content?: string }>;
      };
      const systemPrompt = body.messages?.find((message) => message.role === 'system')?.content ?? '';

      expect(init?.headers).toMatchObject({
        Authorization: 'Bearer local-test-key'
      });
      expect(body.model).toBe('local-test-model');

      if (systemPrompt.includes('互动悬疑游戏策划')) {
        return new Response(JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                title: '本地密钥故事大纲',
                premise: '本地保存的密钥驱动了这次故事生成。',
                twist: '兜底模板没有参与这次大纲生成。',
                secret: '测试会确认请求头里的密钥。',
                openingHook: '屏幕先亮起的是远端返回的开场。',
                modeGoal: '用模型返回内容完成建局。',
                suggestedBackground: '你带着本地保存的配置进入现场。',
                suggestedTags: ['冷静']
              })
            }
          }]
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      return new Response(JSON.stringify({
        choices: [{
          message: {
            content: JSON.stringify({
              bible: {
                title: '本地密钥剧本',
                genre: '测试悬疑',
                playerCountLabel: '1 人',
                premise: '模型返回的剧本前提。',
                background: '模型返回的背景。',
                currentCrisis: '模型返回的危机。',
                coreSecret: '模型返回的秘密。',
                outline: ['模型节点一', '模型节点二', '模型节点三'],
                endings: ['模型结局'],
                roles: [{
                  id: 'remote-role',
                  archetypeId: 'engineer',
                  label: '远端调查员',
                  publicIdentity: '由本地密钥请求返回的角色',
                  hiddenDrive: '证明测试确实经过 LLM 请求。',
                  relationshipHook: '和这条断言绑定。',
                  specialty: '检查请求头。',
                  suggestedTag: '冷静',
                  suggestedBackground: '你记得本地保存过 API Key。',
                  stats: { physique: 2, mind: 3, empathy: 2 },
                  startingItems: ['sealant-foam'],
                  coreTag: '冷静',
                  secretAgenda: {
                    title: '确认本地密钥被使用',
                    description: '让测试命中模型返回内容。',
                    successHint: '检查 fetch 调用。',
                    triggerKeywords: ['密钥'],
                    requiredProgress: 1
                  }
                }]
              },
              scenario: {
                title: '本地密钥剧本',
                premise: '模型返回的剧本前提。',
                openingLine: '模型返回的开场。',
                macroObjective: '确认请求没有直接走兜底。'
              }
            })
          }
        }]
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    localStorage.setItem('wax-museum.llm-settings', JSON.stringify({
      apiKey: 'local-test-key',
      model: 'local-test-model',
      baseUrl: 'https://llm.test/v1/'
    }));

    render(
      <MemoryRouter initialEntries={[{
        pathname: '/create/draft',
        state: {
          prompt: '本地密钥测试',
          storyGameMode: 'survival',
          playerCount: 1,
          roundCount: 8
        }
      }]}>
        <AppRoutes />
      </MemoryRouter>
    );

    expect(await screen.findByText('本地密钥故事大纲')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /远端调查员/ })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://llm.test/v1/chat/completions');
  });
});
