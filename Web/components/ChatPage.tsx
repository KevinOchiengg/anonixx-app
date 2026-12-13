"use client";
/** Link Up chat between two connected people: the thread and the composer. A message's
 * actions live in chat/ChatBubble, voice recording in lib/useVoiceRecorder, and everything
 * else (media, mute, pin, archive, safety) in Chat info: click the name. */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import useDraft from "@/lib/useDraft";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { FONTS_HREF, fontStyleById } from "@/lib/chatTheme";
import { uploadFile, type UploadKind } from "@/lib/upload";
import { connectSocket } from "@/lib/socket";
import type { Socket } from "socket.io-client";
import AppShell from "./AppShell";
import CallRoom, { type CallInfo } from "./CallRoom";
import { callsApi, callInfo } from "@/lib/calls";
import { chatsApi, mutedLabel, MUTE_OPTIONS, type Prefs } from "@/lib/chats";
import useVoiceRecorder from "@/lib/useVoiceRecorder";
import ChatInfo from "./rooms/ChatInfo";
import CameraSheet from "./chat/CameraSheet";
import ChatBubble, { type Msg } from "./chat/ChatBubble";
import "../app/chat-media.css";
import { ArrowLeft, BellOff, Camera, EllipsisVertical, ImagePlus, Mic, Phone, SendHorizontal, Video, X } from "lucide-react";
import { askConfirm } from "@/lib/confirm";
import { offerPush } from "@/lib/pushAsk";
import AuthorAvatar from "./AuthorAvatar";
import LinkedUp from "./LinkedUp";

type Conn = {
  other_anonymous_name: string; other_user_id?: string; other_is_online: boolean; confession: string; is_sender?: boolean;
  removable_at?: string | null; other_avatar_url?: string | null; other_gender?: string | null; inside_since?: string | null;
  knock_pitch?: string | null; knock_intents?: string[]; pinned?: boolean; archived?: boolean; muted_until?: string | null;
};
type Profile = { font_style: string; profile_picture_url: string | null };
type MenuView = "menu" | "mute" | "report" | null;

const MAX_MEDIA = 10;   // photos and videos sent in one go
const REPORT_REASONS: [string, string][] = [
  ["abuse", "Abuse or harassment"], ["spam", "Spam"], ["explicit", "Unwanted explicit content"],
  ["self-harm-concern", "I'm worried about them"], ["other", "Other"],
];

function Inner({ id }: { id: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [conn, setConn] = useState<Conn | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [text, setText] = useDraft(`chat:${id}`, ""); // unsent message survives leaving
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [menu, setMenu] = useState<MenuView>(null);
  const [sending, setSending] = useState<{ done: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [room, setRoom] = useState<CallInfo | null>(null);
  const [callBusy, setCallBusy] = useState(false);
  const roomRef = useRef<CallInfo | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [once, setOnce] = useState<{ media_url: string; media_type: string } | null>(null);
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [info, setInfo] = useState(false);
  const [typing, setTyping] = useState(false);
  const [presence, setPresence] = useState<boolean | null>(null);
  const [sockUp, setSockUp] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [cam, setCam] = useState(false);   // live camera: take a photo or video now
  const seenIds = useRef<Set<string> | null>(null);   // here when the chat opened: these don't animate in
  const bottom = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);
  const sock = useRef<Socket | null>(null);
  const lastTyping = useRef(0);
  const typingTimer = useRef<number | null>(null);
  const router = useRouter();
  const voice = useVoiceRecorder(setError);

  useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(""), 3000); return () => window.clearTimeout(t); }, [toast]);

  const load = useCallback(async () => {
    try {
      const r = await api<{ messages: Msg[]; connection: Conn; chat_profile?: Profile }>(
        `/drops/connections/${id}/messages`,
      );
      setMsgs(r.messages);
      setConn(r.connection);
      if (r.chat_profile) setProfile(r.chat_profile);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
    // Live updates come over the socket; this slow poll only catches anything it missed.
    const t = window.setInterval(load, 20000);
    return () => window.clearInterval(t);
  }, [load]);

  // Live updates: any change in this chat reloads it; typing shows in the header.
  useEffect(() => {
    const so = connectSocket();
    if (!so) return;
    sock.current = so;
    setSockUp(true);
    const refresh = (d: { connectionId?: string }) => { if (d?.connectionId === id) load(); };
    ["new_message", "messages_seen", "messages_delivered", "message_deleted", "message_reaction", "message_opened"].forEach((ev) => so.on(ev, refresh));
    so.on("user_typing", (d: { connectionId?: string }) => {
      if (d?.connectionId !== id) return;
      setTyping(true);
      if (typingTimer.current) window.clearTimeout(typingTimer.current);
      typingTimer.current = window.setTimeout(() => setTyping(false), 3000);
    });
    return () => {
      if (typingTimer.current) window.clearTimeout(typingTimer.current);
      so.disconnect();
      sock.current = null;
      setSockUp(false);
    };
  }, [id, load]);

  const otherId = conn?.other_user_id;
  useEffect(() => {
    const so = sock.current;
    if (!so || !sockUp || !otherId) return;
    const on = (d: { userId?: string }) => { if (d?.userId === otherId) setPresence(true); };
    const off = (d: { userId?: string }) => { if (d?.userId === otherId) setPresence(false); };
    so.on("user_online", on);
    so.on("user_offline", off);
    return () => { so.off("user_online", on); so.off("user_offline", off); };
  }, [otherId, sockUp]);
  useEffect(() => { setPresence(null); }, [conn?.other_is_online]);

  useEffect(() => {
    if (conn && seenIds.current === null) seenIds.current = new Set(msgs.map((m) => m.id));
  }, [conn, msgs]);

  useEffect(() => {
    if (msgs.length !== lastCount.current) {
      lastCount.current = msgs.length;
      bottom.current?.scrollIntoView({ block: "end" });
    }
  }, [msgs]);

  function onType(v: string) {
    setText(v);
    const now = Date.now();
    if (v && now - lastTyping.current > 2000) {
      lastTyping.current = now;
      sock.current?.emit("typing", { connectionId: id });
    }
  }

  // ── Sending: text, photo, video and voice; a pending reply rides along.
  async function post(body: Record<string, unknown>, reload = true) {
    await api(`/drops/connections/${id}/message`, { body: { content: "", ...body, ...(replyTo ? { reply_to_id: replyTo.id } : {}) } });
    setReplyTo(null);
    void offerPush(setError);
    if (reload) await load();
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await fn(); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  function send(e: React.FormEvent) {
    e.preventDefault();
    const content = text.trim();
    if (!content) return;
    void run(async () => { await post({ content }); setText(""); });
  }

  // Several photos and videos at once: they upload together, then go out in the order picked.
  function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files || []);
    e.target.value = "";
    sendFiles(picked);
  }

  function sendFiles(picked: File[]) {
    if (!picked.length) return;
    const files = picked
      .map((file) => ({ file, kind: (file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : null) as UploadKind | null }))
      .filter((f): f is { file: File; kind: UploadKind } => !!f.kind)
      .slice(0, MAX_MEDIA);
    if (!files.length) { setError("Pick photos or videos."); return; }
    if (picked.length > MAX_MEDIA) setError(`Up to ${MAX_MEDIA} at a time. Sending the first ${MAX_MEDIA}.`);
    void run(async () => {
      setSending({ done: 0, total: files.length });
      let done = 0;
      const urls = await Promise.all(files.map(async (f) => {
        const url = await uploadFile(f.file, f.kind);
        setSending({ done: ++done, total: files.length });
        return url;
      }));
      for (let i = 0; i < files.length; i++) await post({ media_url: urls[i], media_type: files[i].kind }, false);
      setSending(null);
      await load();
    }).finally(() => setSending(null));
  }

  function sendVoice() {
    const clip = voice.clip;
    if (!clip || busy) return;
    void run(async () => {
      await post({ media_url: await uploadFile(clip.blob, "voice"), media_type: "voice", duration_seconds: clip.secs });
      voice.discard();
    });
  }

  // ── Message actions
  const act = (fn: () => Promise<unknown>) => { setSel(null); fn().then(() => load()).catch((err) => setError((err as Error).message)); };
  const react = (m: Msg, emoji: string) => act(() => api(`/drops/connections/${id}/messages/${m.id}/react`, { body: { emoji } }));
  const removeMsg = (m: Msg, forEveryone: boolean) => act(() => api(`/drops/connections/${id}/messages/${m.id}/delete`, { body: { for_everyone: forEveryone } }));
  async function copy(m: Msg) {
    setSel(null);
    try { await navigator.clipboard.writeText(m.content || ""); setToast("Copied."); } catch { setError("Could not copy."); }
  }
  // View once: opens a single time, then it's gone for the receiver.
  async function openOnce(m: Msg) {
    try { setOnce(await api<{ media_url: string; media_type: string }>(`/drops/connections/${id}/messages/${m.id}/open`, { method: "POST" })); }
    catch (err) { setError((err as Error).message); }
    await load();
  }

  // ── Calls: one button, then voice or video. Their Room settings decide; the server says if not.
  function openRoom(next: CallInfo | null) { roomRef.current = next; setRoom(next); }
  async function call(video: boolean) {
    setMenu(null);
    if (callBusy || !conn) return;
    setCallBusy(true);
    setError("");
    try {
      const r = await callsApi.direct(id, video);
      openRoom(callInfo(r, { other: { name: conn.other_anonymous_name, avatar_url: profile?.profile_picture_url, ...(r.other || {}) } }));
    } catch (e) {
      setError((e as Error).message || "Could not start the call.");
    } finally {
      setCallBusy(false);
    }
  }

  // ── ⋮ menu: Mute, Clear chat, Report, Block
  const applyPrefs = (p: Prefs) => setConn((c) => (c ? { ...c, ...p } : c));
  async function mute(v: string) {
    setMenu(null);
    try { applyPrefs(await chatsApi.prefs(id, { mute: v })); setToast(v === "off" ? "Notifications on." : "Muted."); } catch (err) { setError((err as Error).message); }
  }
  async function clearChat() {
    setMenu(null);
    if (!(await askConfirm({ title: "Clear this chat?", message: "Only for you. They keep their copy.", confirmLabel: "Clear chat", tone: "danger", icon: "delete" }))) return;
    try { await chatsApi.clear(id); setInfo(false); await load(); setToast("Chat cleared."); } catch (err) { setError((err as Error).message); }
  }
  async function report(reason: string) {
    setMenu(null);
    if (!conn?.other_user_id) return;
    try { await api(`/users/${conn.other_user_id}/report`, { body: { reason } }); setToast("Report received. Thank you."); }
    catch (e) { setError((e as Error).message); }
  }
  async function reportFake() {
    setMenu(null);
    if (!(await askConfirm({ title: "Their confession was fake?", message: "We'll review it. If it was, you get your coins back.", confirmLabel: "Report", tone: "danger", icon: "report" }))) return;
    try { await api("/deception-reports", { body: { connection_id: id } }); setToast("Report sent for review."); }
    catch (e) { setError((e as Error).message); }
  }
  async function block() {
    setMenu(null);
    if (!conn?.other_user_id) return;
    if (!(await askConfirm({ title: "Block this person?", message: "The chat closes and they can't knock again.", confirmLabel: "Block", tone: "danger", icon: "block" }))) return;
    try { await api(`/users/${conn.other_user_id}/block?via=chat`, { method: "POST" }); router.push("/inbox"); }
    catch (e) { setError((e as Error).message); }
  }
  async function removeFromRoom() {
    const unlocks = conn?.removable_at ? new Date(conn.removable_at) : null;
    if (unlocks && unlocks > new Date()) {
      setError(`You can end this chat from ${unlocks.toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}. Something wrong? Block them now.`);
      return;
    }
    if (!(await askConfirm({ title: "End this chat?", message: `It closes for you and ${conn?.other_anonymous_name || "them"}. They'd have to knock again.`, confirmLabel: "End chat", tone: "danger", icon: "leave" }))) return;
    try { await api(`/drops/connections/${id}/remove`, { method: "POST" }); router.push("/inbox"); }
    catch (e) { setError((e as Error).message); }
  }

  const name = conn?.other_anonymous_name || "…";
  const online = presence ?? !!conn?.other_is_online;
  // A guest sees the Room's picture; the owner sees the guest's own avatar (the chat profile is the owner's).
  const pic = conn?.is_sender ? conn?.other_avatar_url : (profile?.profile_picture_url || conn?.other_avatar_url);
  const toggleMenu = (v: MenuView) => setMenu((cur) => (cur === v || (v === "menu" && cur) ? null : v));

  return (
    <div className="chat u-themed" style={fontStyleById(profile?.font_style)}>
      <LinkedUp connectionId={id} name={name} />
      <link rel="stylesheet" href={FONTS_HREF} precedence="default" />
      <div className="chat-head u-chat-head">
        <Link href="/inbox" className="chat-back" aria-label="Back to Rooms"><ArrowLeft size={22} strokeWidth={2} aria-hidden /></Link>
        <button type="button" className="mx-headbtn" onClick={() => setInfo(true)} aria-label={`${name}, contact info`}>
          <span className="u-ava">
            <span>
              <AuthorAvatar src={pic} seed={conn?.other_user_id} name={name} gender={conn?.other_gender} size={38} />
            </span>
            {online ? <em /> : null}
          </span>
          <span className="u-head-t">
            <b><span className="u-name">{name}</span>{conn?.muted_until ? <BellOff className="mx-muted" size={13} strokeWidth={2} aria-label="Muted" /> : null}</b>
            {typing || online ? <small>{typing ? "typing…" : "online"}</small> : null}
          </span>
        </button>
        <button className="chat-round" onClick={() => call(true)} disabled={callBusy || !!room} aria-label={`Video call ${name}`}>
          <Video size={19} strokeWidth={2} aria-hidden />
        </button>
        <button className="chat-round" onClick={() => call(false)} disabled={callBusy || !!room} aria-label={`Voice call ${name}`}>
          <Phone size={18} strokeWidth={2} aria-hidden />
        </button>
        <button className="chat-round" onClick={() => toggleMenu("menu")} aria-label="More" aria-expanded={!!menu}><EllipsisVertical size={18} strokeWidth={2} aria-hidden /></button>
        {menu ? (
          <div className="menu" role="menu">
            {menu === "mute" ? (
              <>
                <button className="sub" onClick={() => setMenu("menu")}>‹ Mute for</button>
                {MUTE_OPTIONS.map(([v, l]) => <button key={v} onClick={() => mute(v)}>{l}</button>)}
              </>
            ) : menu === "report" ? (
              <>
                <button className="sub" onClick={() => setMenu("menu")}>‹ What&apos;s wrong with {name}?</button>
                {!conn?.is_sender ? <button className="danger" onClick={reportFake}>Their confession was fake</button> : null}
                {REPORT_REASONS.map(([v, l]) => <button key={v} onClick={() => report(v)}>{l}</button>)}
              </>
            ) : (
              <>
                {conn?.muted_until ? <button onClick={() => mute("off")}>Unmute ({mutedLabel(conn.muted_until).toLowerCase()})</button>
                  : <button onClick={() => setMenu("mute")}>Mute</button>}
                <button onClick={clearChat}>Clear chat</button>
                {conn?.other_user_id ? <button className="danger" onClick={() => setMenu("report")}>Report</button> : null}
                {conn?.other_user_id ? <button className="danger" onClick={block}>Block {name}</button> : null}
              </>
            )}
          </div>
        ) : null}
      </div>
      {room ? <CallRoom info={room} onClose={() => { openRoom(null); load(); }} /> : null}
      {once ? (
        <div className="u-modal" onClick={() => setOnce(null)}>
          {once.media_type === "video" ? <video src={once.media_url} controls autoPlay playsInline onClick={(e) => e.stopPropagation()} />
            : <Image src={once.media_url} alt="" width={800} height={1000} />}
          <button className="u-modal-x" aria-label="Close" onClick={() => setOnce(null)}><X size={20} strokeWidth={2} aria-hidden /></button>
        </div>
      ) : null}
      <div className="chat-log" onClick={() => menu && setMenu(null)}>
        {msgs.map((m, i) => (
          <ChatBubble
            key={m.id}
            m={m}
            end={!msgs[i + 1] || !!msgs[i + 1].is_own !== !!m.is_own}
            fresh={!!seenIds.current && !seenIds.current.has(m.id)}
            otherName={conn?.other_anonymous_name || "Them"}
            open={sel === m.id}
            onToggle={() => setSel(sel === m.id ? null : m.id)}
            onReact={react}
            onReply={(x) => { setReplyTo(x); setSel(null); }}
            onCopy={copy}
            onDelete={removeMsg}
            onOpenOnce={openOnce}
          />
        ))}
        <div ref={bottom} />
      </div>
      {error ? <div className="err pad">{error}</div> : null}
      {cam ? <CameraSheet onClose={() => setCam(false)} onShot={(f) => { setCam(false); sendFiles([f]); }} /> : null}
      {sending ? <div className="chat-sending" role="status">{sending.done < sending.total ? `Uploading ${sending.done + 1} of ${sending.total}…` : `Sending ${sending.total}…`}</div> : null}
      {toast ? <div className="ic-note" role="status">{toast}</div> : null}
      {info && conn ? (
        <ChatInfo
          id={id} conn={conn} avatar={profile?.profile_picture_url}
          onClose={() => setInfo(false)} onPrefs={applyPrefs}
          onCall={(video) => { setInfo(false); void call(video); }}
          onClear={clearChat} onBlock={block}
          onReport={() => { setInfo(false); setMenu("report"); }}
          onRemove={conn.is_sender ? () => { setInfo(false); void removeFromRoom(); } : undefined}
        />
      ) : null}
      {replyTo ? (
        <div className="reply-bar">
          <span><b>Replying to {replyTo.is_own ? "yourself" : name}</b><small>{replyTo.content || (replyTo.media_type === "voice" ? "Voice note" : replyTo.media_type === "image" ? "Photo" : replyTo.media_type === "video" ? "Video" : "Message")}</small></span>
          <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply"><X size={20} strokeWidth={2} aria-hidden /></button>
        </div>
      ) : null}
      {voice.recording ? (
        <div className="chat-input">
          <span className="rec-dot" />
          <span className="grow">Recording {Math.floor(voice.secs / 60)}:{String(voice.secs % 60).padStart(2, "0")}</span>
          <button type="button" className="pill ghost" onClick={() => voice.stop(true)}>Cancel</button>
          <button type="button" className="pill" onClick={() => voice.stop(false)}>Done</button>
        </div>
      ) : voice.clip ? (
        <div className="chat-input">
          <audio className="grow vn-preview" src={voice.clip.url} controls aria-label="Your voice note" />
          <button type="button" className="pill ghost" onClick={voice.discard} disabled={busy}>Discard</button>
          <button type="button" className="pill" onClick={sendVoice} disabled={busy}>{busy ? "Sending…" : "Send"}</button>
        </div>
      ) : (
        <form className="chat-input chat-pill" onSubmit={send}>
          <input ref={fileInput} type="file" accept="image/*,video/*" multiple hidden onChange={pickFile} />
          <span className="chat-pill-field">
            <input value={text} onChange={(e) => onType(e.target.value)} placeholder="Say something…" maxLength={1000} />
            <button type="button" className="icon-btn" onClick={() => fileInput.current?.click()} disabled={busy} aria-label="Attach photos or videos"><ImagePlus size={20} strokeWidth={2} aria-hidden /></button>
            <button type="button" className="icon-btn" onClick={() => setCam(true)} disabled={busy} aria-label="Take a photo or video"><Camera size={20} strokeWidth={2} aria-hidden /></button>
          </span>
          {text.trim() ? (
            <button className="chat-send" disabled={busy} aria-label="Send"><SendHorizontal size={19} strokeWidth={2.2} aria-hidden /></button>
          ) : (
            <button type="button" className="chat-send" onClick={() => { setError(""); void voice.start(); }} disabled={busy} aria-label="Record voice note"><Mic size={19} strokeWidth={2.2} aria-hidden /></button>
          )}
        </form>
      )}
    </div>
  );
}

export default function ChatPage({ id }: { id: string }) {
  return (
    <AppShell brand={false} title="" header={false}>
      <Inner id={id} />
    </AppShell>
  );
}
