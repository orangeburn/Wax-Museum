import {t} from '../lib/i18n';
import type { ActionResponse, ItemId, SessionSnapshot } from '@wax-museum/shared';
import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import { Button, Card, CardContent, CardHeader, Chip, TextArea } from '@heroui/react';
import { Link, useParams } from 'react-router-dom';
import { getSession, postAction, postPublicMessage } from '../lib/api';

/** Estimate AP cost for a suggestion label based on keyword heuristics. */
function estimateApCost(hint: string): number {
  if (/查看|背包|提示/.test(hint)) return 0;
  if (/前往|移动/.test(hint)) return 2;
  if (/修理|强行/.test(hint)) return 3;
  if (/使用|说服/.test(hint)) return 2;
  return 1;
}

function getLocationLabel(snapshot: SessionSnapshot, locationId: string) {
  return snapshot.world.locations[locationId]?.label ?? locationId;
}

function getLocationDescription(snapshot: SessionSnapshot, locationId: string) {
  return snapshot.world.locations[locationId]?.description ?? t("这个区域的信息暂时缺失。");
}

function formatNpcAction(action?: string) {
  switch (action) {
    case 'share-clue': return t("分享线索");
    case 'pressure': return t("施压");
    case 'observe': return t("观察");
    case 'collect-item': return t("收集物资");
    case 'use-item': return t("使用物品");
    case 'reposition': return t("移动");
    default: return action ?? t("尚未行动");
  }
}

function formatStress(stress: number) {
  if (stress >= 4) return t("高压");
  if (stress >= 2) return t("紧绷");
  return t("稳定");
}

export function GamePage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const [session, setSession] = useState<SessionSnapshot | null>(null);
  const [intent, setIntent] = useState('');
  const [publicMessage, setPublicMessage] = useState('');
  const [actionFeedback, setActionFeedback] = useState<ActionResponse | null>(null);
  const [gmOpen, setGmOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId) {
      return;
    }

    setLoading(true);
    getSession(sessionId)
      .then((snapshot) => {
        setSession(snapshot);
        setError(null);
      })
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setLoading(false));
  }, [sessionId]);

  useEffect(() => {
    function openGmWindow() {
      setGmOpen(true);
    }

    window.addEventListener('wax-museum:open-gm', openGmWindow);
    return () => window.removeEventListener('wax-museum:open-gm', openGmWindow);
  }, []);

  const latestEntry = useMemo(() => session?.logTail.at(-1) ?? null, [session]);
  const itemLabels: Partial<Record<ItemId, string>> = session?.scenario?.glossary?.itemLabels ?? {};
  const secretAgenda = session?.player.secretAgenda ?? null;
  const isResolved = session?.phase === 'escaped' || session?.phase === 'failed';
  const currentEnvironment = session ? (session.world.environment?.[session.player.locationId] ?? []) : [];
  const resolutionTitle = (session?.phase==='escaped'?t("你活着离开了"):t("未能逃离"))+' '+(session?.scenario.title ?? t("现场"));
  const resolutionSummary =
    actionFeedback?.narration.scene ??
    latestEntry?.publicText ??
    (session?.phase === 'escaped' ? t("撤离完成。") : t("秩序彻底崩塌。"));
  const playerAp = session?.world.playerActionPoints ?? 0;
  const activeActorId = session?.world.activeActorId;
  const gmNpcTraces = session?.gmNpcTraces ?? [];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionId || !intent.trim() || sending) {
      return;
    }

    setSending(true);
    setError(null);
    try {
      const response = await postAction(sessionId, intent);
      setSession(response.sessionSnapshot);
      setActionFeedback(response);
      setIntent('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("行动失败"));
    } finally {
      setSending(false);
    }
  }

  async function submitSuggestedCommand(command: string) {
    setIntent(command);
    if (!sessionId || sending) {
      return;
    }

    setSending(true);
    setError(null);
    try {
      const response = await postAction(sessionId, command);
      setSession(response.sessionSnapshot);
      setActionFeedback(response);
      setIntent('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("行动失败"));
    } finally {
      setSending(false);
    }
  }

  async function handleEndRound() {
    if (!sessionId || sending || !session || session.phase !== 'active') {
      return;
    }

    setSending(true);
    setError(null);
    try {
      const response = await postAction(sessionId, "结束回合");
      setSession(response.sessionSnapshot);
      setActionFeedback(response);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("结束回合失败"));
    } finally {
      setSending(false);
    }
  }

  async function handlePublicMessageSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionId || !publicMessage.trim() || sending || session?.phase !== 'active') {
      return;
    }

    setSending(true);
    setError(null);
    try {
      const snapshot = await postPublicMessage(sessionId, publicMessage);
      setSession(snapshot);
      setPublicMessage('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("公屏发送失败"));
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return <main className="shell game-loading">{t("同步故事现场…")}</main>;
  }

  if (!session) {
    return (
      <main className="shell game-loading">
        <div>
          <p className="error-copy">{error ?? t("未找到该存档。")}</p>
          <div className="hero-actions" style={{ justifyContent: 'center' }}>
            <Link to="/" className="muted-copy">{t("返回")}</Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="shell shell-game">
      {gmOpen ? (
        <section className="gm-window" role="dialog" aria-modal="false" aria-label={t("GM模式 NPC 思考与行动过程")}>
          <header className="gm-window-header">
            <div>
              <p className="panel-kicker">{t("GM 模式")}</p>
              <h2>{t("NPC 思考与行动")}</h2>
            </div>
            <Button type="button" size="sm" variant="secondary" onClick={() => setGmOpen(false)}>
              {t("关闭")}
            </Button>
          </header>
          <div className="gm-window-body">
            {gmNpcTraces.length ? gmNpcTraces.map((trace) => (
              <article key={trace.id} className="gm-npc-card">
                <div className="gm-npc-title">
                  <div>
                    <h3>{trace.name}</h3>
                    <p>{trace.publicIdentity}</p>
                  </div>
                  <Chip size="sm" variant="soft">{trace.attitude}</Chip>
                </div>
                <div className="gm-npc-meta">
                  <span>{trace.locationLabel}</span>
                  <span>{`AP ${trace.actionPoints}`}</span>
                  <span>{`${formatStress(trace.thought.stress)} ${trace.thought.stress}/5`}</span>
                  <span>{formatNpcAction(trace.lastAction)}</span>
                </div>
                <dl className="gm-thought-grid">
                  <div>
                    <dt>{t("隐藏动机")}</dt>
                    <dd>{trace.hiddenDrive}</dd>
                  </div>
                  <div>
                    <dt>{t("当前目标")}</dt>
                    <dd>{trace.thought.shortTermGoal}</dd>
                  </div>
                  <div>
                    <dt>{t("策略")}</dt>
                    <dd>{trace.thought.strategy}</dd>
                  </div>
                  <div>
                    <dt>{t("状态")}</dt>
                    <dd>{trace.status}</dd>
                  </div>
                </dl>
                <div className="gm-npc-section">
                  <p className="panel-kicker">{t("行动记忆")}</p>
                  <ol className="gm-memory-list">
                    {trace.memory.length ? trace.memory.map((entry, index) => (
                      <li key={`${trace.id}-memory-${index}`}>{entry}</li>
                    )) : (
                      <li className="muted-copy">{t("还没有留下行动记录。")}</li>
                    )}
                  </ol>
                </div>
                <div className="gm-npc-section">
                  <p className="panel-kicker">{t("可选行动")}</p>
                  <div className="gm-action-list">
                    {trace.availableActionsHint.slice(0, 6).map((hint) => (
                      <span key={hint}>{hint}</span>
                    ))}
                  </div>
                </div>
              </article>
            )) : (
              <p className="muted-copy">{t("当前剧本没有可追踪的 NPC。")}</p>
            )}
          </div>
        </section>
      ) : null}

      {/* ── Status Ribbon ── */}
      <header className="status-ribbon">
        <div className="ribbon-heading">
          <p className="panel-kicker">{t("主线目标")}</p>
          <h1>{session.objectives.macroObjective}</h1>
        </div>
        <div className="ribbon-stats">
          <Chip size="sm" variant="soft">{`${t("回合")} ${session.world.currentRound ?? 1}/${session.world.maxRounds ?? 8}`}</Chip>
          <Chip size="sm" variant="soft">{`AP ${playerAp}`}</Chip>
          <Chip size="sm" variant="soft">{session.objectives.countdownLabel}</Chip>
          <Chip className={session.world.danger > 2 ? 'danger-chip' : ''} size="sm" variant="soft">{`${t("危险")} ${session.world.danger}`}</Chip>
          <Chip size="sm" variant="soft">{`HP ${session.player.hp}`}</Chip>
          <Chip size="sm" variant="soft">{`San ${session.player.san}`}</Chip>
          <Chip className={`phase-chip phase-${session.phase}`} size="sm" variant="soft">{session.phase}</Chip>
        </div>
      </header>

      {/* ── Resolution Banner ── */}
      {isResolved ? (
        <section className={`resolution-banner resolution-${session.phase}`}>
          <div className="resolution-copy">
            <p className="panel-kicker">{session.phase === 'escaped' ? t("任务完成") : t("任务结束")}</p>
            <h2>{resolutionTitle}</h2>
            <p className="muted-copy">{resolutionSummary}</p>
          </div>
          <div className="resolution-stats" aria-label={t("结算摘要")}>
            <div>
              <span>{session.scenario.countdown.label}</span>
              <strong>{session.world.oxygen}</strong>
            </div>
            <div>
              <span>{t("危险等级")}</span>
              <strong>{session.world.danger}</strong>
            </div>
            <div>
              <span>{t("总行动")}</span>
              <strong>{session.world.turn}</strong>
            </div>
          </div>
        </section>
      ) : null}

      {/* ── Main Grid ── */}
      <section className="game-grid">
        {/* ── Left: Player Info ── */}
        <aside className="sidebar player-rail">
          <Card className="section-surface">
            <CardHeader className="panel-header">
              <p className="panel-kicker">{t("角色")}</p>
              <h2>{session.player.archetypeLabel}</h2>
            </CardHeader>
            <CardContent className="writer-stage">
              <div className="stat-stack">
                <div><span>{t("体魄")}</span><strong>{session.player.stats.physique}</strong></div>
                <div><span>{t("心智")}</span><strong>{session.player.stats.mind}</strong></div>
                <div><span>{t("感性")}</span><strong>{session.player.stats.empathy}</strong></div>
              </div>
              <div className="sidebar-block">
                <p className="panel-kicker">{t("标签")}</p>
                <div className="tag-list">
                  {session.player.tags.map((tag) => (
                    <Chip key={tag} size="sm" variant="soft">{tag}</Chip>
                  ))}
                </div>
              </div>
              <div className="sidebar-block">
                <p className="panel-kicker">{t("物品")}</p>
                <ul className="item-list">
                  {session.player.inventory.length ? session.player.inventory.map((item) => <li key={item}>{itemLabels[item] ?? item}</li>) : <li className="muted-copy">{t("无")}</li>}
                </ul>
              </div>
            </CardContent>
          </Card>
          {secretAgenda ? (
            <Card className="section-surface">
              <CardHeader className="panel-header">
                <p className="panel-kicker">{t("秘密目标")}</p>
                <h2>{secretAgenda.title}</h2>
              </CardHeader>
              <CardContent className="writer-stage">
                <p>{secretAgenda.description}</p>
                <Chip className={secretAgenda.status === 'completed' ? 'success-chip' : ''} size="sm" variant="soft">
                  {session.objectives.secretAgendaStatus ?? `${secretAgenda.progress}/${secretAgenda.requiredProgress}`}
                </Chip>
              </CardContent>
            </Card>
          ) : null}
          {session.scenario.npcs?.length ? (
            <Card className="section-surface">
              <CardHeader className="panel-header">
                <p className="panel-kicker">NPC</p>
              </CardHeader>
              <CardContent>
                <ul className="item-list">
                  {session.scenario.npcs.map((npc) => (
                    <li key={npc.id}>
                      <strong>{npc.name}</strong>（{npc.attitude}）
                      <div>@{getLocationLabel(session, npc.locationId)}</div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </aside>

        {/* ── Center: Story Flow ── */}
        <section className="log-panel">
          <Card className="section-surface">
            <CardHeader className="log-header">
              <div>
                <p className="panel-kicker">{t("行动指引")}</p>
                <h2>{session.objectives.dynamicGuide}</h2>
              </div>
              <Chip className="location-pill" size="sm" variant="soft">{getLocationLabel(session, session.player.locationId)}</Chip>
            </CardHeader>
            <CardContent className="narration-preview">
              <p className="panel-kicker">{t("最新事件")}</p>
              <p>{actionFeedback?.narration.scene ?? latestEntry?.publicText ?? t("你的第一条行动会出现在这里。")}</p>
              {(actionFeedback?.narration.systems ?? []).length > 0 ? (
                <div className="system-tags">
                  {(actionFeedback?.narration.systems ?? []).map((entry) => (
                    <Chip key={entry} size="sm" variant="soft">{entry}</Chip>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <ol className="log-stream">
            {session.logTail.map((entry) => (
              <li key={`${entry.step}-${entry.timestamp}`} className={`log-entry tier-${entry.tier}`}>
                <div className="log-meta">
                  <span>#{entry.step}</span>
                  <strong>{entry.filteredAction}</strong>
                </div>
                <p>{entry.publicText}</p>
                <small>{entry.systemText}</small>
              </li>
            ))}
          </ol>

          <Card className="section-surface public-chat-panel">
            <CardHeader className="panel-header">
              <p className="panel-kicker">{t("公屏")}</p>
              <h2>{t("所有角色可见")}</h2>
            </CardHeader>
            <CardContent className="public-chat-content">
              <ol className="public-chat-stream">
                {(session.publicMessages ?? []).length ? (session.publicMessages ?? []).map((message) => (
                  <li key={message.id} className={`public-message public-message-${message.speakerType}`}>
                    <div className="public-message-meta">
                      <strong>{message.speakerLabel}</strong>
                      <span>#{message.step}</span>
                    </div>
                    <p>{message.content}</p>
                  </li>
                )) : (
                  <li className="muted-copy">{t("还没有人开口。")}</li>
                )}
              </ol>
              <form className="public-chat-form" onSubmit={handlePublicMessageSubmit}>
                <TextArea
                  aria-label={t("公屏发言")}
                  rows={2}
                  value={publicMessage}
                  maxLength={180}
                  onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setPublicMessage(event.target.value)}
                  placeholder={session.phase === 'active' ? t("向所有角色发一条公开信息…") : t("本局已结束。")}
                  disabled={session.phase !== 'active'}
                  variant="secondary"
                />
                <Button type="submit" variant="secondary" isDisabled={sending || session.phase !== 'active' || !publicMessage.trim()}>
                  {t("发送")}
                </Button>
              </form>
            </CardContent>
          </Card>

          <form className="command-form" onSubmit={handleSubmit}>
            <span className="field-label">{session.phase === 'active' ? t("行动输入") : t("本局已结束")}</span>
            <div className="command-row">
              <TextArea
                aria-label={t("自然语言行动")}
                rows={2}
                value={intent}
                onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setIntent(event.target.value)}
                placeholder={session.phase === 'active' ? t("描述你想做的事…") : t("返回首页再开一局。")}
                disabled={session.phase !== 'active'}
                variant="secondary"
              />
              <Button type="submit" variant="primary" isDisabled={sending || session.phase !== 'active'}>
                {sending ? '…' : t("执行行动")}
              </Button>
            </div>
            {error ? <p className="error-copy">{error}</p> : null}
            {!isResolved ? (
              <Link to="/" className="muted-copy" style={{ fontSize: '0.75rem' }}>{t("返回首页")}</Link>
            ) : (
              <div className="hero-actions">
                <Link to={`/session/${session.sessionId}/finale`} className="finale-link">{t("生成结算故事")}</Link>
                <Link to="/" className="muted-copy">{t("再开一局")}</Link>
              </div>
            )}
          </form>
        </section>

        {/* ── Right: Actions & Location ── */}
        <aside className="sidebar route-rail">
          <Card className="section-surface">
            <CardHeader className="panel-header">
              <p className="panel-kicker">{t("当前位置")}</p>
              <h2>{getLocationLabel(session, session.player.locationId)}</h2>
            </CardHeader>
            <CardContent>
              <p>{getLocationDescription(session, session.player.locationId)}</p>
            </CardContent>
          </Card>
          <Card className="section-surface scene-environment-panel">
            <CardHeader className="panel-header">
              <p className="panel-kicker">{t("现场动态")}</p>
              <h2>{t("同场景可见")}</h2>
            </CardHeader>
            <CardContent>
              <ol className="scene-environment-list">
                {currentEnvironment.length ? currentEnvironment.map((entry) => (
                  <li key={entry.id}>
                    <div>
                      <strong>{entry.actorLabel}</strong>
                      <span>{`R${entry.round} / #${entry.step}`}</span>
                    </div>
                    <p>{entry.summary}</p>
                  </li>
                )) : (
                  <li className="muted-copy">{t("这个场景暂时没有新的可见变化。")}</li>
                )}
              </ol>
            </CardContent>
          </Card>
          <Card className="section-surface">
            <CardHeader className="panel-header">
              <p className="panel-kicker">{t("本回合顺序")}</p>
              <h2>{t("投骰决定先后")}</h2>
            </CardHeader>
            <CardContent>
              <ol className="turn-order-list">
                {(session.world.turnOrder ?? []).map((entry, index) => (
                  <li key={entry.actorId} className={entry.actorId === activeActorId ? 'active-turn-entry' : ''}>
                    <span>{index + 1}</span>
                    <strong>{entry.actorLabel}</strong>
                    <em>{entry.initiative}</em>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
          <Card className="section-surface">
            <CardHeader className="panel-header">
              <p className="panel-kicker">{t("可用行动")}</p>
            </CardHeader>
            <CardContent className="writer-stage">
              <div className="suggestion-list">
                {session.objectives.availableActionsHint.map((hint) => {
                  const cost = estimateApCost(hint);
                  return (
                    <Button key={hint} type="button" className="save-item" variant="secondary" onClick={() => submitSuggestedCommand(hint)} isDisabled={sending || session.phase !== 'active'}>
                      <span>{hint}</span>
                      <span className="ap-cost">{cost > 0 ? `${cost} AP` : t("免费")}</span>
                    </Button>
                  );
                })}
              </div>
              {session.phase === 'active' && playerAp > 0 ? (
                <Button type="button" variant="outline" onClick={handleEndRound} isDisabled={sending}>
                  {t("结束当前回合")}
                </Button>
              ) : null}
            </CardContent>
          </Card>
          <Card className="section-surface">
            <CardHeader className="panel-header">
              <p className="panel-kicker">{t("已探索")}</p>
            </CardHeader>
            <CardContent>
              <ul className="item-list">
                {session.world.visitedLocations.map((locationId) => (
                  <li key={locationId}>{getLocationLabel(session, locationId)}</li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </aside>
      </section>
    </main>
  );
}
