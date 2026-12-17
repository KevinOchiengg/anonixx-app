/** Control room: run the agent team (goal, stop-all, autonomy, activity with undo, messages). Web twin: Web/app/admin/agents/page.tsx. */
import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowDownRight, ArrowUpRight, BellRing, Check, FileText, MessageSquare, MessageSquarePlus, Pause, PenLine, Play,
  Power, RotateCcw, Send, ShieldAlert, Target, Trash2, TriangleAlert, Users, X, Zap,
} from 'lucide-react-native';

import { rs, rp, rf, RADIUS } from '../../utils/responsive';
import { useToast } from '../../components/ui/Toast';
import { confirm } from '../../utils/confirm';
import T from '../../utils/theme';
import { apiFetch, AdminHeader } from './adminShared';

const OK = '#34d399';
const WARN = '#f5b041';
const BAD = '#ff7b7b';
const TABS = [['today', 'Today'], ['team', 'Team'], ['activity', 'Activity'], ['messages', 'Messages']];
const TILES = ['visitors', 'signups', 'watch_minutes', 'knocks'];
const AUTONOMY = [['ask', 'Ask me'], ['tell', 'Do & tell'], ['silent', 'Autopilot']];
const LEVELS = [['', 'All'], ['needs_you', 'Needs you'], ['failed', 'Problems'], ['done', 'Done']];
const KIND_ICON = { report: FileText, action: Zap, draft: PenLine, alert: TriangleAlert, note: MessageSquare };
const HUES = [12, 340, 280, 220, 190, 160, 40, 300, 250, 100];

const hue = (key) => { let h = 0; for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0; return HUES[h % HUES.length]; };
const ago = (iso) => {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
const delta = (s) => {
  if (!s || s.length < 9) return null;
  const base = s.slice(-9, -2).reduce((x, y) => x + y, 0) / 7;
  return base ? Math.round(((s[s.length - 2] - base) / base) * 100) : null;
};
const statusOf = (a, stopped) => {
  if (stopped) return ['Stopped', BAD];
  if (a.paused) return [a.on_demand ? 'Off' : 'Paused', BAD];
  if (a.last?.level === 'needs_you') return ['Waiting for you', T.primary];
  return [a.days.length ? 'On duty' : 'On call', OK];
};

function Face({ name, id, size = rs(38) }) {
  const initials = name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return (
    <View style={[st.face, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: `hsl(${hue(id)}, 70%, 55%)` }]}>
      <Text style={[st.faceText, { fontSize: size * 0.36 }]}>{initials}</Text>
    </View>
  );
}

function Bars({ data, color }) {
  const max = Math.max(...data, 1);
  return (
    <View style={st.bars}>
      {data.map((v, i) => <View key={i} style={[st.bar, { height: `${Math.max(6, (v / max) * 100)}%`, backgroundColor: color }]} />)}
    </View>
  );
}

export default function AdminControlScreen({ navigation }) {
  const { showToast } = useToast();
  const [tab, setTab] = useState('today');
  const [room, setRoom] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [agentFilter, setAgentFilter] = useState('');
  const [level, setLevel] = useState('');
  const [to, setTo] = useState('team');

  const load = useCallback(async () => {
    const r = await apiFetch('/admin/control');
    if (r.ok) setRoom(r.data);
    else showToast({ type: 'error', message: r.data?.detail || 'Could not open the control room.' });
  }, [showToast]);
  useEffect(() => { load(); }, [load]);

  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const flipStop = async () => {
    const stopped = room.config.stopped;
    if (!stopped && !(await confirm({
      title: 'Stop the whole team?', message: 'Every agent stops at the start of its next run until you start them again.',
      confirmLabel: 'Stop all', tone: 'danger', icon: 'warning',
    }))) return;
    const r = await apiFetch('/admin/control/config', { method: 'PUT', body: { stopped: !stopped } });
    if (r.ok) load(); else showToast({ type: 'error', message: 'Could not save that.' });
  };

  if (!room) {
    return (
      <SafeAreaView style={st.safe} edges={['top']}>
        <AdminHeader title="Control room" sub="Your agent team runs Anonixx. You set the direction." onBack={() => navigation.goBack()} />
        <ActivityIndicator color={T.primary} style={{ marginTop: rs(60) }} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={st.safe} edges={['top']}>
      <AdminHeader title="Control room" sub="Your agent team runs Anonixx. You set the direction." onBack={() => navigation.goBack()} />
      <ScrollView style={st.fill} contentContainerStyle={st.page} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={T.primary} />}>
      <View style={st.top}>
        <TouchableOpacity style={[st.power, room.config.stopped && st.powerOff]} onPress={flipStop} activeOpacity={0.85} accessibilityRole="switch" accessibilityState={{ checked: !room.config.stopped }}>
          <Power size={rs(16)} color={room.config.stopped ? BAD : OK} strokeWidth={2} />
          <View>
            <Text style={st.powerTitle}>{room.config.stopped ? 'Team stopped' : 'Team running'}</Text>
            <Text style={st.powerSub}>{room.config.stopped ? 'Tap to start' : 'Tap to stop all'}</Text>
          </View>
        </TouchableOpacity>
      </View>
      <Goal goal={room.config.goal} onDone={load} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.tabsWrap} contentContainerStyle={st.tabs}>
        {TABS.map(([id, label]) => {
          const n = id === 'activity' ? room.needs_you : id === 'messages' ? room.team_open : 0;
          return (
            <TouchableOpacity key={id} style={[st.tab, tab === id && st.tabOn]} onPress={() => setTab(id)} accessibilityRole="tab" accessibilityState={{ selected: tab === id }}>
              <Text style={[st.tabText, tab === id && st.tabTextOn]}>{label}</Text>
              {n ? <View style={st.count}><Text style={st.countText}>{n}</Text></View> : null}
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <View style={st.body}>
        {tab === 'activity' ? (
          <ActivityTab agents={room.agents} agent={agentFilter} setAgent={setAgentFilter} level={level} setLevel={setLevel} onChange={load} />
        ) : tab === 'messages' ? (
          <MessagesTab agents={room.agents} to={to} setTo={setTo} onChange={load} />
        ) : tab === 'today' ? (
          <TodayTab room={room} onNeeds={() => { setLevel('needs_you'); setTab('activity'); }} onDone={load} />
        ) : (
          <TeamTab room={room} onDone={load} onMessage={(k) => { setTo(k); setTab('messages'); }} onActivity={(k) => { setAgentFilter(k); setLevel(''); setTab('activity'); }} />
        )}
      </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Goal({ goal, onDone }) {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(goal);
  useEffect(() => setVal(goal), [goal]);
  const save = async () => {
    const r = await apiFetch('/admin/control/config', { method: 'PUT', body: { goal: val } });
    if (r.ok) { setEdit(false); onDone(); }
  };
  return (
    <View style={st.goal}>
      <View style={st.goalIc}><Target size={rs(18)} color={T.primary} strokeWidth={2} /></View>
      {edit ? (
        <View style={{ flex: 1, gap: rp(8) }}>
          <TextInput style={st.input} value={val} onChangeText={setVal} maxLength={300} autoFocus placeholder="Double Google visitors this month" placeholderTextColor={T.textMuted} />
          <View style={st.row}>
            <TouchableOpacity style={[st.btn, st.btnPrimary]} onPress={save}><Text style={st.btnTextOn}>Save</Text></TouchableOpacity>
            <TouchableOpacity style={st.btn} onPress={() => { setVal(goal); setEdit(false); }}><Text style={st.btnText}>Cancel</Text></TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity style={{ flex: 1 }} onPress={() => setEdit(true)} activeOpacity={0.8}>
          <Text style={st.goalLabel}>TEAM GOAL</Text>
          <Text style={st.goalText}>{goal || 'Set one goal the whole team works toward'}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

function TodayTab({ room, onNeeds, onDone }) {
  const p = room.pulse;
  const label = Object.fromEntries(p.metrics.map((m) => [m.key, m.label]));
  return (
    <View style={{ gap: rp(14) }}>
      {!room.linked ? (
        <View style={[st.card, { borderColor: 'rgba(245,176,65,0.4)' }]}>
          <Text style={st.cardTitle}>Link your agents</Text>
          <Text style={st.muted}>Add AGENT_API_KEY on Render and where the agents run. Until then they can&apos;t read your messages or log here.</Text>
        </View>
      ) : null}
      {room.needs_you ? (
        <TouchableOpacity style={st.needs} onPress={onNeeds} activeOpacity={0.85}>
          <View style={st.needsIc}><BellRing size={rs(20)} color="#fff" strokeWidth={2} /></View>
          <View style={{ flex: 1 }}>
            <Text style={st.needsTitle}>{room.needs_you} waiting for you</Text>
            <Text style={st.needsSub}>Your agents need a yes or no</Text>
          </View>
          <View style={st.needsGo}><Text style={st.needsGoText}>Review</Text></View>
        </TouchableOpacity>
      ) : null}
      <View style={st.tiles}>
        {TILES.map((k) => {
          const s = p.series[k] || [];
          const d = delta(s);
          const up = d === null || d >= 0;
          return (
            <View key={k} style={st.tile}>
              <Text style={st.tileLabel}>{label[k]}</Text>
              <Text style={st.tileValue}>{(s[s.length - 2] ?? 0).toLocaleString()}</Text>
              <View style={st.row}>
                {d === null ? null : up ? <ArrowUpRight size={rs(13)} color={OK} /> : <ArrowDownRight size={rs(13)} color={BAD} />}
                <Text style={[st.tileDelta, { color: d === null ? T.textSecondary : up ? OK : BAD }]}>{d === null ? 'yesterday' : `${Math.abs(d)}% vs usual`}</Text>
              </View>
              <Bars data={s.slice(0, -1)} color={up ? 'rgba(52,211,153,0.45)' : 'rgba(255,123,123,0.45)'} />
            </View>
          );
        })}
      </View>
      <View style={st.card}>
        <Text style={st.cardTitle}>Unusual moves</Text>
        {p.anomalies.length ? p.anomalies.map((a) => (
          <View key={a.key} style={st.move}>
            {a.change >= 0 ? <ArrowUpRight size={rs(16)} color={OK} /> : <ArrowDownRight size={rs(16)} color={BAD} />}
            <View style={{ flex: 1 }}>
              <Text style={st.moveTitle}>{a.label} {a.change >= 0 ? 'up' : 'down'} {Math.abs(a.change)}%</Text>
              <Text style={st.muted}>{a.value.toLocaleString()} vs {a.avg.toLocaleString()} usual</Text>
            </View>
          </View>
        )) : <Text style={st.muted}>Nothing unusual. Steady day.</Text>}
      </View>
      <Budget config={room.config} onDone={onDone} />
    </View>
  );
}

function Budget({ config, onDone }) {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(config.budget_usd ? String(config.budget_usd) : '');
  const { budget_usd: budget, spent_usd: spent } = config;
  const used = budget ? Math.min(100, Math.round((spent / budget) * 100)) : 0;
  const save = async () => {
    const r = await apiFetch('/admin/control/config', { method: 'PUT', body: { budget_usd: val ? Number(val) : 0 } });
    if (r.ok) { setEdit(false); onDone(); }
  };
  return (
    <View style={st.card}>
      <View style={st.spread}>
        <Text style={st.cardTitle}>Monthly budget</Text>
        {!edit ? <TouchableOpacity onPress={() => setEdit(true)}><Text style={st.link}>{budget ? 'Change' : 'Set'}</Text></TouchableOpacity> : null}
      </View>
      {edit ? (
        <View style={st.row}>
          <TextInput style={[st.input, { flex: 1 }]} value={val} onChangeText={(t) => setVal(t.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" placeholder="US$ 50" placeholderTextColor={T.textMuted} autoFocus />
          <TouchableOpacity style={[st.btn, st.btnPrimary]} onPress={save}><Text style={st.btnTextOn}>Save</Text></TouchableOpacity>
        </View>
      ) : budget ? (
        <>
          <View style={st.meter}><View style={[st.meterFill, { width: `${used}%`, backgroundColor: used >= 90 ? BAD : OK }]} /></View>
          <Text style={st.muted}>${spent.toFixed(2)} of ${budget} used this month. The team stops itself at the limit.</Text>
        </>
      ) : <Text style={st.muted}>No limit set. Set one so agent runs never surprise you.</Text>}
    </View>
  );
}

function TeamTab({ room, onDone, onMessage, onActivity }) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState('');
  const run = async (key, path, method, body) => {
    setBusy(key);
    const r = await apiFetch(path, { method, body });
    setBusy('');
    if (r.ok) onDone(); else showToast({ type: 'error', message: r.data?.detail || 'Could not save that.' });
  };
  return (
    <View style={{ gap: rp(12) }}>
      {room.agents.map((a) => {
        const [label, color] = statusOf(a, room.config.stopped);
        return (
          <View key={a.key} style={st.card}>
            <View style={st.row}>
              <Face name={a.name} id={a.key} />
              <View style={{ flex: 1 }}>
                <Text style={st.cardTitle}>{a.name}</Text>
                <View style={st.row}><View style={[st.dot, { backgroundColor: color }]} /><Text style={[st.status, { color: color === OK ? T.textSecondary : color }]}>{label}</Text></View>
              </View>
              {a.days.length ? (
                <TouchableOpacity style={st.iconBtn} disabled={busy === a.key} onPress={() => run(a.key, `/admin/agents/${a.key}/pause`, 'PUT', { paused: !a.paused })} accessibilityLabel={a.paused ? `Start ${a.name}` : `Pause ${a.name}`}>
                  {a.paused ? <Play size={rs(16)} color={T.text} strokeWidth={2} /> : <Pause size={rs(16)} color={T.text} strokeWidth={2} />}
                </TouchableOpacity>
              ) : null}
            </View>
            <Text style={st.role}>{a.role}</Text>
            <TouchableOpacity style={st.last} onPress={() => onActivity(a.key)} activeOpacity={0.8}>
              {a.last ? <><Text style={st.lastTitle} numberOfLines={1}>{a.last.title}</Text><Text style={st.muted}>{ago(a.last.at)}</Text></> : <Text style={st.muted}>Nothing logged yet</Text>}
            </TouchableOpacity>
            <View style={st.dial}>
              {AUTONOMY.map(([id, l]) => (
                <TouchableOpacity key={id} style={[st.dialBtn, a.autonomy === id && st.dialOn]} disabled={busy === a.key}
                  onPress={() => run(a.key, `/admin/control/agents/${a.key}`, 'PUT', { autonomy: id })} accessibilityRole="radio" accessibilityState={{ checked: a.autonomy === id }}>
                  <Text style={[st.dialText, a.autonomy === id && st.btnTextOn]}>{l}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity style={st.msgBtn} onPress={() => onMessage(a.key)}>
              <MessageSquarePlus size={rs(15)} color={T.text} strokeWidth={2} />
              <Text style={st.btnText}>Message{a.open ? ` · ${a.open}` : ''}</Text>
            </TouchableOpacity>
          </View>
        );
      })}
      <View style={st.card}>
        <View style={st.row}><ShieldAlert size={rs(17)} color={WARN} strokeWidth={2} /><Text style={st.cardTitle}>Always asks you first</Text></View>
        {room.red_list.map((r) => <Text key={r} style={st.muted}>• {r}</Text>)}
      </View>
    </View>
  );
}

function ActivityTab({ agents, agent, setAgent, level, setLevel, onChange }) {
  const { showToast } = useToast();
  const [data, setData] = useState(null);
  const [skip, setSkip] = useState(0);
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState('');
  const names = Object.fromEntries(agents.map((a) => [a.key, a.name]));

  const load = useCallback(async (from = 0) => {
    const q = `skip=${from}&limit=30${agent ? `&agent=${agent}` : ''}${level ? `&level=${level}` : ''}`;
    const r = await apiFetch(`/admin/control/activity?${q}`);
    if (r.ok) setData((d) => (from && d ? { ...r.data, items: [...d.items, ...r.data.items] } : r.data));
  }, [agent, level]);
  useEffect(() => { setSkip(0); load(0); }, [load]);

  const act = async (it, path, body) => {
    setBusy(it.id);
    const r = await apiFetch(`/admin/control/activity/${it.id}/${path}`, { method: 'POST', body: body || {} });
    setBusy('');
    if (r.ok) { load(0); onChange(); } else showToast({ type: 'error', message: r.data?.detail || 'Could not do that.' });
  };

  return (
    <View style={st.stack}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.hscroll} contentContainerStyle={st.chips}>
        {LEVELS.map(([id, l]) => (
          <TouchableOpacity key={id} style={[st.chip, level === id && st.chipOn]} onPress={() => setLevel(id)}><Text style={[st.chipText, level === id && st.btnTextOn]}>{l}</Text></TouchableOpacity>
        ))}
        <TouchableOpacity style={[st.chip, agent && st.chipOn]} onPress={() => setAgent('')}><Text style={[st.chipText, agent && st.btnTextOn]}>{agent ? `${names[agent]} ✕` : 'Every agent'}</Text></TouchableOpacity>
      </ScrollView>
      {!data ? <ActivityIndicator color={T.primary} style={{ marginTop: rs(30) }} /> : !data.items.length ? (
        <View style={st.empty}><Text style={st.cardTitle}>{level === 'needs_you' ? 'Nothing waiting for you.' : 'Nothing here yet.'}</Text><Text style={st.muted}>Agent actions, reports and questions show up here.</Text></View>
      ) : data.items.map((it) => {
        const Icon = KIND_ICON[it.kind] || Zap;
        const asking = it.level === 'needs_you' && !it.resolved_at;
        const tint = it.level === 'failed' ? BAD : it.level === 'needs_you' ? T.primary : it.level === 'done' ? OK : T.textSecondary;
        return (
          <View key={it.id} style={[st.entry, asking && { borderColor: T.primaryBorder }, it.undone_at && { opacity: 0.55 }]}>
            <TouchableOpacity style={st.row} onPress={() => setOpen(open === it.id ? '' : it.id)} activeOpacity={0.8}>
              <View style={[st.entryDot, { borderColor: tint }]}><Icon size={rs(14)} color={tint} strokeWidth={2} /></View>
              <View style={{ flex: 1 }}>
                <Text style={st.lastTitle}>{it.title}</Text>
                <Text style={st.muted}>{names[it.agent] || it.agent} · {ago(it.created_at)}{it.undone_at ? ' · undone' : it.resolved_at ? ` · ${it.decision === 'approve' ? 'approved' : 'declined'}` : ''}</Text>
              </View>
            </TouchableOpacity>
            {open === it.id && it.detail ? <Text style={st.detail}>{it.detail}</Text> : null}
            {asking || (it.undo && !it.undone_at) ? (
              <View style={st.row}>
                {asking ? (
                  <>
                    <TouchableOpacity style={[st.btn, st.btnPrimary]} disabled={busy === it.id} onPress={() => act(it, 'resolve', { decision: 'approve' })}><Check size={rs(14)} color="#fff" /><Text style={st.btnTextOn}>Yes, do it</Text></TouchableOpacity>
                    <TouchableOpacity style={st.btn} disabled={busy === it.id} onPress={() => act(it, 'resolve', { decision: 'reject' })}><X size={rs(14)} color={T.text} /><Text style={st.btnText}>No</Text></TouchableOpacity>
                  </>
                ) : null}
                {it.undo && !it.undone_at ? (
                  <TouchableOpacity style={st.btn} disabled={busy === it.id} onPress={() => act(it, 'undo')}><RotateCcw size={rs(14)} color={T.text} /><Text style={st.btnText}>Undo</Text></TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}
      {data && data.items.length < data.total ? (
        <TouchableOpacity style={[st.btn, { alignSelf: 'center' }]} onPress={() => { const n = skip + 30; setSkip(n); load(n); }}><Text style={st.btnText}>Show more</Text></TouchableOpacity>
      ) : null}
    </View>
  );
}

function MessagesTab({ agents, to, setTo, onChange }) {
  const { showToast } = useToast();
  const [items, setItems] = useState(null);
  const [view, setView] = useState('open');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const names = Object.fromEntries(agents.map((a) => [a.key, a.name]));

  const load = useCallback(async () => {
    const r = await apiFetch(`/admin/control/instructions?status=${view}`);
    if (r.ok) setItems(r.data.items);
  }, [view]);
  useEffect(() => { load(); }, [load]);

  const send = async () => {
    if (text.trim().length < 2) return;
    setBusy(true);
    const r = await apiFetch('/admin/control/instructions', { method: 'POST', body: { to, text: text.trim() } });
    setBusy(false);
    if (r.ok) { setText(''); setView('open'); load(); onChange(); } else showToast({ type: 'error', message: r.data?.detail || 'Could not send.' });
  };
  const withdraw = async (id) => { await apiFetch(`/admin/control/instructions/${id}`, { method: 'DELETE' }); load(); onChange(); };

  return (
    <View style={st.stack}>
      <View style={st.card}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.hscroll} contentContainerStyle={st.chips}>
          <TouchableOpacity style={[st.chip, to === 'team' && st.chipOn]} onPress={() => setTo('team')}>
            <Users size={rs(13)} color={to === 'team' ? '#fff' : T.textSecondary} /><Text style={[st.chipText, to === 'team' && st.btnTextOn]}>Whole team</Text>
          </TouchableOpacity>
          {agents.map((a) => (
            <TouchableOpacity key={a.key} style={[st.chip, to === a.key && st.chipOn]} onPress={() => setTo(a.key)}>
              <Text style={[st.chipText, to === a.key && st.btnTextOn]}>{a.name}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <TextInput style={[st.input, st.area]} value={text} onChangeText={setText} multiline maxLength={2000}
          placeholder={to === 'team' ? 'Tell the whole team what matters this week…' : `What should ${names[to]} do next?`} placeholderTextColor={T.textMuted} />
        <View style={st.spread}>
          <Text style={[st.muted, { flex: 1 }]}>They read it at the start of their next run, then reply here.</Text>
          <TouchableOpacity style={[st.btn, st.btnPrimary, (busy || text.trim().length < 2) && { opacity: 0.5 }]} disabled={busy || text.trim().length < 2} onPress={send}>
            <Send size={rs(14)} color="#fff" /><Text style={st.btnTextOn}>{busy ? 'Sending…' : 'Send'}</Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={st.row}>
        {[['open', 'In progress'], ['done', 'Done']].map(([id, l]) => (
          <TouchableOpacity key={id} style={[st.chip, view === id && st.chipOn]} onPress={() => setView(id)}><Text style={[st.chipText, view === id && st.btnTextOn]}>{l}</Text></TouchableOpacity>
        ))}
      </View>
      {!items ? <ActivityIndicator color={T.primary} /> : !items.length ? (
        <View style={st.empty}><Text style={st.cardTitle}>{view === 'open' ? 'No open instructions.' : 'Nothing finished yet.'}</Text><Text style={st.muted}>Anything you send shows here with the replies.</Text></View>
      ) : items.map((i) => {
        const state = i.status === 'done' ? 'Done' : i.status === 'working' ? 'Working on it' : i.seen_by.length ? `Seen by ${i.seen_by.map((s) => names[s] || s).join(', ')}` : 'Waiting for next run';
        return (
          <View key={i.id} style={{ gap: rp(6) }}>
            <View style={st.me}>
              <View style={st.spread}>
                <Text style={st.chipText}>{i.to === 'team' ? 'Whole team' : names[i.to] || i.to} · <Text style={{ color: i.status === 'done' ? OK : i.status === 'working' ? WARN : T.textSecondary }}>{state}</Text></Text>
                {i.status !== 'done' ? <TouchableOpacity onPress={() => withdraw(i.id)} accessibilityLabel="Withdraw"><Trash2 size={rs(15)} color={T.textSecondary} /></TouchableOpacity> : null}
              </View>
              <Text style={st.msgText}>{i.text}</Text>
              <Text style={st.muted}>{ago(i.created_at)}</Text>
            </View>
            {(i.replies || []).map((r, n) => (
              <View key={n} style={st.them}>
                <Face name={names[r.agent] || r.agent} id={r.agent} size={rs(26)} />
                <View style={{ flex: 1 }}>
                  <Text style={st.lastTitle}>{names[r.agent] || r.agent} <Text style={st.muted}>{ago(r.at)}</Text></Text>
                  <Text style={st.msgText}>{r.text}</Text>
                </View>
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  fill: { flex: 1 },
  page: { paddingBottom: rs(60) },
  body: { padding: rp(16), gap: rp(12) },
  stack: { gap: rp(12) },
  hscroll: { flexGrow: 0, flexShrink: 0 },
  top: { paddingHorizontal: rp(16), alignItems: 'flex-start' },
  power: { flexDirection: 'row', alignItems: 'center', gap: rp(10), paddingVertical: rp(8), paddingHorizontal: rp(14), borderRadius: 999, backgroundColor: 'rgba(52,211,153,0.1)', borderWidth: 1, borderColor: 'rgba(52,211,153,0.4)' },
  powerOff: { backgroundColor: 'rgba(255,123,123,0.1)', borderColor: 'rgba(255,123,123,0.45)' },
  powerTitle: { color: T.text, fontWeight: '800', fontSize: rf(13) },
  powerSub: { color: T.textSecondary, fontSize: rf(11) },
  goal: { flexDirection: 'row', alignItems: 'center', gap: rp(12), margin: rp(16), marginBottom: rp(4), padding: rp(14), borderRadius: RADIUS.lg, backgroundColor: T.primaryTint, borderWidth: 1, borderColor: T.primaryBorder },
  goalIc: { width: rs(38), height: rs(38), borderRadius: rs(12), alignItems: 'center', justifyContent: 'center', backgroundColor: T.primaryGlow },
  goalLabel: { color: T.primary, fontSize: rf(10), fontWeight: '800', letterSpacing: 0.8 },
  goalText: { color: T.text, fontSize: rf(15), fontWeight: '700', marginTop: rp(2) },
  tabsWrap: { flexGrow: 0, flexShrink: 0, marginTop: rp(10) },
  tabs: { paddingHorizontal: rp(16), gap: rp(6) },
  tab: { flexDirection: 'row', alignItems: 'center', gap: rp(6), paddingVertical: rp(8), paddingHorizontal: rp(14), borderRadius: 999, borderWidth: 1, borderColor: T.borderStrong },
  tabOn: { backgroundColor: T.surfaceAlt, borderColor: T.primary },
  tabText: { color: T.textSecondary, fontWeight: '700', fontSize: rf(13) },
  tabTextOn: { color: T.text },
  count: { minWidth: rs(18), height: rs(18), paddingHorizontal: rp(5), borderRadius: 999, backgroundColor: T.primary, alignItems: 'center', justifyContent: 'center' },
  countText: { color: '#fff', fontSize: rf(10), fontWeight: '800' },
  card: { backgroundColor: T.surface, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: T.border, padding: rp(14), gap: rp(10) },
  cardTitle: { color: T.text, fontWeight: '700', fontSize: rf(15) },
  muted: { color: T.textSecondary, fontSize: rf(12), lineHeight: rf(17) },
  link: { color: T.primary, fontWeight: '700', fontSize: rf(13) },
  row: { flexDirection: 'row', alignItems: 'center', gap: rp(8), flexWrap: 'wrap' },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: rp(10) },
  needs: { flexDirection: 'row', alignItems: 'center', gap: rp(12), padding: rp(14), borderRadius: RADIUS.lg, backgroundColor: T.primary },
  needsIc: { width: rs(42), height: rs(42), borderRadius: rs(14), alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.2)' },
  needsTitle: { color: '#fff', fontWeight: '800', fontSize: rf(15) },
  needsSub: { color: 'rgba(255,255,255,0.85)', fontSize: rf(12) },
  needsGo: { paddingVertical: rp(7), paddingHorizontal: rp(12), borderRadius: 999, backgroundColor: '#fff' },
  needsGoText: { color: '#1a1a1a', fontWeight: '800', fontSize: rf(12) },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: rp(10) },
  tile: { width: '48%', flexGrow: 1, backgroundColor: T.surface, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: T.border, padding: rp(14), gap: rp(2), overflow: 'hidden' },
  tileLabel: { color: T.textSecondary, fontSize: rf(12), fontWeight: '600' },
  tileValue: { color: T.text, fontSize: rf(24), fontWeight: '800' },
  tileDelta: { fontSize: rf(11), fontWeight: '700' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: rs(28), marginTop: rp(8) },
  bar: { flex: 1, borderRadius: 2 },
  move: { flexDirection: 'row', alignItems: 'center', gap: rp(10), padding: rp(10), borderRadius: RADIUS.md, backgroundColor: T.surfaceAlt },
  moveTitle: { color: T.text, fontWeight: '700', fontSize: rf(13) },
  meter: { height: rs(10), borderRadius: 999, backgroundColor: T.surfaceAlt, overflow: 'hidden' },
  meterFill: { height: '100%', borderRadius: 999 },
  face: { alignItems: 'center', justifyContent: 'center' },
  faceText: { color: '#fff', fontWeight: '800' },
  dot: { width: rs(8), height: rs(8), borderRadius: rs(4) },
  status: { fontSize: rf(12), fontWeight: '700' },
  role: { color: T.text, fontSize: rf(13), lineHeight: rf(19), opacity: 0.85 },
  iconBtn: { width: rs(34), height: rs(34), borderRadius: rs(10), alignItems: 'center', justifyContent: 'center', backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  last: { padding: rp(10), borderRadius: RADIUS.md, backgroundColor: T.surfaceAlt, gap: rp(2) },
  lastTitle: { color: T.text, fontWeight: '600', fontSize: rf(13) },
  dial: { flexDirection: 'row', padding: 3, gap: 3, borderRadius: rs(11), backgroundColor: T.surfaceAlt },
  dialBtn: { flex: 1, paddingVertical: rp(8), borderRadius: rs(8), alignItems: 'center' },
  dialOn: { backgroundColor: T.primary },
  dialText: { color: T.textSecondary, fontWeight: '700', fontSize: rf(12) },
  msgBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: rp(7), paddingVertical: rp(9), borderRadius: rs(11), borderWidth: 1, borderColor: T.borderStrong },
  btn: { flexDirection: 'row', alignItems: 'center', gap: rp(5), paddingVertical: rp(8), paddingHorizontal: rp(14), borderRadius: rs(10), borderWidth: 1, borderColor: T.borderStrong, backgroundColor: T.surface },
  btnPrimary: { backgroundColor: T.primary, borderColor: T.primary },
  btnText: { color: T.text, fontWeight: '700', fontSize: rf(13) },
  btnTextOn: { color: '#fff', fontWeight: '700', fontSize: rf(13) },
  chips: { gap: rp(6), paddingBottom: rp(2) },
  chip: { flexDirection: 'row', alignItems: 'center', gap: rp(5), paddingVertical: rp(7), paddingHorizontal: rp(12), borderRadius: 999, borderWidth: 1, borderColor: T.borderStrong },
  chipOn: { backgroundColor: T.primary, borderColor: T.primary },
  chipText: { color: T.textSecondary, fontWeight: '700', fontSize: rf(12) },
  empty: { alignItems: 'center', gap: rp(4), padding: rp(30), borderRadius: RADIUS.lg, borderWidth: 1, borderStyle: 'dashed', borderColor: T.borderStrong },
  entry: { backgroundColor: T.surface, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: T.border, padding: rp(12), gap: rp(10) },
  entryDot: { width: rs(32), height: rs(32), borderRadius: rs(16), alignItems: 'center', justifyContent: 'center', borderWidth: 1, backgroundColor: T.surfaceAlt },
  detail: { color: T.textSecondary, fontSize: rf(13), lineHeight: rf(19), padding: rp(10), borderRadius: RADIUS.md, backgroundColor: T.surfaceAlt },
  input: { color: T.text, fontSize: rf(14), padding: rp(12), borderRadius: RADIUS.md, backgroundColor: T.surfaceAlt, borderWidth: 1, borderColor: T.border },
  area: { minHeight: rs(90), textAlignVertical: 'top' },
  me: { padding: rp(12), borderRadius: RADIUS.lg, backgroundColor: T.primaryTint, borderWidth: 1, borderColor: T.primaryBorder, gap: rp(6) },
  them: { flexDirection: 'row', gap: rp(10), marginLeft: rp(16), padding: rp(12), borderRadius: RADIUS.lg, backgroundColor: T.surface, borderWidth: 1, borderColor: T.border },
  msgText: { color: T.text, fontSize: rf(14), lineHeight: rf(20) },
});
