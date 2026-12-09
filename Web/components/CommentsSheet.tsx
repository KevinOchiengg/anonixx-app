"use client";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import useDraft from "@/lib/useDraft";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { linkedChat } from "@/lib/linkup";
import { api, type Post } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { uploadFile } from "@/lib/upload";
import AudioWave from "./AudioWave";
import { ChevronDown, Reply, Smile, Close, Pin, ImageIcon, Mic, Gif, Send } from "./feedicons";
import { Heart } from "./icons";
import { MessageSquareMore } from "lucide-react";
import AuthorAvatar from "@/components/AuthorAvatar";
import { askConfirm } from "@/lib/confirm";
import AuthorSheet from "./AuthorSheet";
import { useKnock } from "./KnockPay";

type Comment = {
  id: string;
  content: string;
  anonymous_name: string;
  user_id?: string | null;
  avatar_url?: string | null;
  gender?: string | null;
  time_ago: string;
  likes_count: number;
  liked_by_me: boolean;
  pinned: boolean;
  is_own_reply?: boolean;
  image_url?: string;
  gif_url?: string;
  voice_url?: string;
  voice_duration?: number;
  replies: Comment[];
};

const QUICK = ["🔥", "❤️", "😂", "😍", "😭", "👏", "💯", "😮"];
const EMOJI = [
  "😀", "😁", "😂", "🤣", "😊", "😍", "😘", "😎", "🥺", "😭", "😢", "😡", "😮", "😴", "🤔", "🙄",
  "🙈", "🙊", "🔥", "❤️", "💔", "💯", "👏", "🙏", "👍", "👎", "💀", "✨", "😈", "🥵", "🫣", "🌑",
];
const MAX_VOICE = 30;
const TENOR = process.env.NEXT_PUBLIC_TENOR_API_KEY;
type Media = { image_url?: string; gif_url?: string; voice_url?: string; voice_duration?: number };
type GifItem = { id: string; tiny: string; full: string };
const mmss = (s: number) => `0:${String(Math.floor(s)).padStart(2, "0")}`;
const MENTION = /@([A-Za-z0-9_.]{2,30})/g;

function Av({ name, src, seed, gender, small }: { name: string; src?: string | null; seed?: string | null; gender?: string | null; small?: boolean }) {
  const n = name || "A";
  if (src) {
    const s = small ? 24 : 36;
    return <Image className={`cmt-av img${small ? " sm" : ""}`} src={src} alt="" width={s} height={s} aria-hidden />;
  }
  return (
    <span className={`cmt-av${small ? " sm" : ""}`} aria-hidden>
      <AuthorAvatar seed={seed} name={n} gender={gender} size={small ? 24 : 36} />
    </span>
  );
}

function Mentions({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  MENTION.lastIndex = 0;
  while ((m = MENTION.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(<span key={`${m.index}`} className="cmt-mention">@{m[1]}</span>);
    last = MENTION.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts.map((p, i) => <Fragment key={i}>{p}</Fragment>)}</>;
}

export default function CommentsSheet({
  postId,
  isOwner = false,
  onClose,
  onCount,
  onNeedAuth,
  returnTo,
  focusId,
}: {
  postId: string;
  /** Where sign-in lands after; defaults to the drop's page. */
  returnTo?: string;
  /** Opened from a notification: this comment goes first, glows briefly, and a reply opens its thread. */
  focusId?: string | null;
  isOwner?: boolean;
  onClose: () => void;
  onCount: (n: number) => void;
  onNeedAuth: () => void;
}) {
  const { user } = useAuth();
  const next = returnTo || `/drop/${postId}`;
  const [items, setItems] = useState<Comment[] | null>(null);
  const [text, setText] = useDraft(`comment:${postId}`, ""); // unsent comment stays per post
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [who, setWho] = useState<Comment | null>(null);   // a commenter's profile, opened from their name
  const router = useRouter();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { knock, ui: knockUi } = useKnock(setError, setNotice);

  // From a commenter's profile: a request on their latest post that they accept or decline
  // (coins leave only on accept), or the chat if you're already linked.
  async function linkUpWith(c: Comment) {
    if (!user) { onNeedAuth(); return; }
    const name = c.anonymous_name || "They";
    try {
      const t = await api<{ connection_id: string | null; post: { id: string; kind: string; anonymous_name: string } | null }>(
        `/chat-profile/${c.user_id}/knock-target`,
      );
      if (t.connection_id) { router.push(`/chat/${t.connection_id}`); return; }
      if (!t.post) { setError(`${name} hasn't posted anything to link up on yet.`); return; }
      await knock(t.post);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const [sort, setSort] = useState<"new" | "top">("new");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [focus, setFocus] = useState<{ top: string; id: string; glow: boolean } | { gone: true } | null>(null);
  const focusDone = useRef(false);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);   // a second click or Enter before the first send finishes is ignored
  const [gifOpen, setGifOpen] = useState(false);
  const [gifQ, setGifQ] = useState("");
  const [gifs, setGifs] = useState<GifItem[]>([]);
  const [gifLoading, setGifLoading] = useState(false);
  const [rec, setRec] = useState(false);
  const [recSecs, setRecSecs] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const recStream = useRef<MediaStream | null>(null);
  const recTimer = useRef(0);
  const recCancel = useRef(false);

  const load = useCallback(async () => {
    try {
      const r = await api<{ threads: Comment[]; thread_count: number }>(`/drops/${postId}/thread`);
      setItems(r.threads.map((c) => ({ ...c, replies: c.replies || [] })));
      onCount(r.thread_count);
      if (focusId && !focusDone.current) {
        focusDone.current = true;
        const top = r.threads.find((c) => c.id === focusId || (c.replies || []).some((x) => x.id === focusId));
        if (!top) setFocus({ gone: true });
        else {
          setFocus({ top: top.id, id: focusId, glow: true });
          if (top.id !== focusId) setOpen((o) => ({ ...o, [top.id]: true }));
        }
      }
    } catch (e) {
      setError((e as Error).message);
      setItems((l) => l ?? []);
    }
  }, [postId, onCount, focusId]);

  useEffect(() => { load(); }, [load]);

  const glow = focus && "glow" in focus && focus.glow;
  useEffect(() => {
    if (!glow) return;
    const t = window.setTimeout(() => setFocus((f) => (f && "glow" in f ? { ...f, glow: false } : f)), 2500);
    return () => window.clearTimeout(t);
  }, [glow]);

  const sorted = useMemo(() => {
    if (!items) return [];
    const base = sort === "top" ? [...items].sort((a, b) => (b.likes_count || 0) - (a.likes_count || 0)) : items;
    const pinned = base.filter((c) => c.pinned);
    const ordered = pinned.length ? [...pinned, ...base.filter((c) => !c.pinned)] : base;
    const top = focus && "top" in focus ? ordered.find((c) => c.id === focus.top) : null;
    return top ? [top, ...ordered.filter((c) => c !== top)] : ordered;
  }, [items, sort, focus]);

  const hotId = useMemo(() => {
    let max = 1;
    let id: string | null = null;
    (items || []).forEach((c) => { if ((c.likes_count || 0) > max) { max = c.likes_count; id = c.id; } });
    return id;
  }, [items]);
  const firstId = items && items.length ? items[items.length - 1].id : null;

  async function send(e?: React.FormEvent, media?: Media) {
    e?.preventDefault();
    if (!user) { onNeedAuth(); return; }
    const content = media ? "" : text.trim();
    if ((!content && !media) || sending.current) return;
    sending.current = true;
    const parent = replyTo;
    const temp: Comment = {
      id: `tmp-${Date.now()}`, content, anonymous_name: "You", avatar_url: user.avatar_url, time_ago: "just now",
      likes_count: 0, liked_by_me: false, pinned: false, replies: [], ...media,
    };
    setItems((l) => {
      const list = l || [];
      if (!parent) return [temp, ...list];
      return list.map((c) => (c.id === parent.id ? { ...c, replies: [...c.replies, temp] } : c));
    });
    if (parent) setOpen((o) => ({ ...o, [parent.id]: true }));
    const keep = text;
    if (!media) setText("");
    setReplyTo(null);
    setPicker(false);
    setGifOpen(false);
    setBusy(true);
    setError("");
    try {
      await api(`/drops/${postId}/thread`, { body: { content, parent_id: parent?.id, ...media } });
      await load();
    } catch (err) {
      setItems((l) =>
        (l || [])
          .filter((c) => c.id !== temp.id)
          .map((c) => ({ ...c, replies: c.replies.filter((r) => r.id !== temp.id) })),
      );
      if (!media) setText(keep);
      setReplyTo(parent);
      setError((err as Error).message);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function pickImage(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!user) { onNeedAuth(); return; }
    setError("");
    setBusy(true);
    try {
      const url = await uploadFile(f, "image");
      await send(undefined, { image_url: url });
    } catch (x) {
      setError((x as Error).message);
      setBusy(false);
    }
  }

  const loadGifs = useCallback(async (q: string) => {
    if (!TENOR) return;
    setGifLoading(true);
    try {
      const kind = q ? "search" : "featured";
      const url = `https://tenor.googleapis.com/v2/${kind}?key=${TENOR}&client_key=anonixx&limit=24&media_filter=tinygif,gif${q ? `&q=${encodeURIComponent(q)}` : ""}`;
      const r = await fetch(url);
      const d = await r.json();
      const list: GifItem[] = (d.results || []).map((g: { id: string; media_formats: Record<string, { url: string }> }) => ({
        id: g.id,
        tiny: g.media_formats.tinygif?.url,
        full: g.media_formats.gif?.url || g.media_formats.tinygif?.url,
      }));
      setGifs(list.filter((g) => g.tiny));
    } catch {
      setGifs([]);
    }
    setGifLoading(false);
  }, []);

  useEffect(() => {
    if (!gifOpen) return;
    const t = setTimeout(() => loadGifs(gifQ.trim()), gifQ ? 350 : 0);
    return () => clearTimeout(t);
  }, [gifOpen, gifQ, loadGifs]);

  const stopStream = () => { recStream.current?.getTracks().forEach((t) => t.stop()); recStream.current = null; };
  useEffect(() => () => {
    window.clearInterval(recTimer.current);
    recCancel.current = true;
    if (recorder.current?.state === "recording") recorder.current.stop();
    stopStream();
  }, []);

  async function startRec() {
    if (!user) { onNeedAuth(); return; }
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Your browser can't record audio. Try Chrome, Edge or Safari.");
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      recStream.current = s;
      const r = new MediaRecorder(s);
      const chunks: BlobPart[] = [];
      const t0 = Date.now();
      r.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
      r.onstop = async () => {
        window.clearInterval(recTimer.current);
        stopStream();
        setRec(false);
        if (recCancel.current) { recCancel.current = false; return; }
        const secs = Math.max(1, Math.min(MAX_VOICE, Math.round((Date.now() - t0) / 1000)));
        setBusy(true);
        try {
          const url = await uploadFile(new Blob(chunks, { type: r.mimeType || "audio/webm" }), "voice");
          await send(undefined, { voice_url: url, voice_duration: secs });
        } catch (x) {
          setError((x as Error).message);
          setBusy(false);
        }
      };
      recorder.current = r;
      recCancel.current = false;
      setRecSecs(0);
      r.start();
      setRec(true);
      setPicker(false);
      setGifOpen(false);
      recTimer.current = window.setInterval(() => {
        const sec = (Date.now() - t0) / 1000;
        setRecSecs(sec);
        if (sec >= MAX_VOICE && r.state === "recording") r.stop();
      }, 200);
    } catch {
      setError("Microphone access is needed to send a voice note.");
    }
  }

  const stopRec = () => { if (recorder.current?.state === "recording") recorder.current.stop(); };
  const cancelRec = () => { recCancel.current = true; stopRec(); };

  async function like(c: Comment) {
    if (!user) { onNeedAuth(); return; }
    if (c.id.startsWith("tmp-")) return;
    const was = c.liked_by_me;
    const flip = (list: Comment[]): Comment[] =>
      list.map((x) =>
        x.id === c.id
          ? { ...x, liked_by_me: !x.liked_by_me, likes_count: Math.max(0, x.likes_count + (x.liked_by_me ? -1 : 1)) }
          : { ...x, replies: flip(x.replies) },
      );
    setItems((l) => (l ? flip(l) : l));
    try {
      await api(`/drops/${postId}/thread/${c.id}/like`, { method: was ? "DELETE" : "POST" });
    } catch {
      setItems((l) => (l ? flip(l) : l));
    }
  }

  async function pin(c: Comment) {
    try {
      await api(`/drops/${postId}/thread/${c.id}/pin`, { method: c.pinned ? "DELETE" : "POST" });
      setItems((l) => (l || []).map((x) => ({ ...x, pinned: c.pinned ? (x.id === c.id ? false : x.pinned) : x.id === c.id })));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const [menuFor, setMenuFor] = useState<string | null>(null);
  const holdTimer = useRef<number | null>(null);
  const cancelHold = () => { if (holdTimer.current) { window.clearTimeout(holdTimer.current); holdTimer.current = null; } };
  function openMenu(c: Comment) {
    cancelHold();
    if (c.content || (c.is_own_reply && !c.id.startsWith("tmp-"))) setMenuFor(c.id);
  }
  async function copy(c: Comment) {
    setMenuFor(null);
    try { await navigator.clipboard.writeText(c.content || ""); setNotice("Copied."); } catch { setError("Couldn't copy that."); }
  }

  async function remove(c: Comment) {
    const replies = c.replies.length;
    const ok = await askConfirm({
      title: "Delete your comment?",
      message: replies ? `The ${replies === 1 ? "reply" : `${replies} replies`} under it go too.` : "It's gone for good.",
      confirmLabel: "Delete",
      icon: "warning",
    });
    if (!ok) return;
    try {
      const r = await api<{ thread_count: number }>(`/drops/${postId}/thread/${c.id}`, { method: "DELETE" });
      setItems((l) => (l || []).filter((x) => x.id !== c.id).map((x) => ({ ...x, replies: x.replies.filter((y) => y.id !== c.id) })));
      if (replyTo?.id === c.id) setReplyTo(null);
      onCount(r.thread_count);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const row = (c: Comment, depth = 0) => {
    const expanded = open[c.id];
    const name = c.anonymous_name || "Anonymous";
    const canOpen = Boolean(c.user_id) && !c.id.startsWith("tmp-");
    const openWho = async () => {
      if (!canOpen) return;
      const chat = user ? await linkedChat(c.user_id) : null;
      if (chat) router.push(`/chat/${chat}`);
      else setWho(c);
    };
    return (
      <div key={c.id} className={`cmt${depth ? " nested" : ""}${glow && focus.id === c.id ? " focus" : ""}`}>
        <div className="cmt-main">
          <button type="button" className="cmt-who" onClick={openWho} disabled={!canOpen} aria-label={`See ${name}'s profile`}>
            <Av name={name} src={c.avatar_url} seed={c.user_id} gender={c.gender} small={depth > 0} />
          </button>
          <div
            className={`cmt-col${menuFor === c.id ? " held" : ""}`}
            onContextMenu={(e) => { e.preventDefault(); openMenu(c); }}
            onPointerDown={() => { holdTimer.current = window.setTimeout(() => openMenu(c), 450); }}
            onPointerUp={cancelHold}
            onPointerLeave={cancelHold}
            onPointerMove={cancelHold}
          >
            <div className="cmt-head">
              <button type="button" className="cmt-who" onClick={openWho} disabled={!canOpen}><b>{name}</b></button>
              {c.pinned ? <span className="cmt-badge pinned"><Pin />Pinned</span> : null}
              {depth === 0 && c.id === firstId && c.id !== hotId ? <span className="cmt-badge first">first</span> : null}
              {depth === 0 && c.id === hotId ? <span className="cmt-badge hot">hot</span> : null}
            </div>
            {c.content ? <div className="cmt-body"><Mentions text={c.content} /></div> : null}
            {c.voice_url ? <div className="cmt-voice"><AudioWave src={c.voice_url} seed={c.id} active /></div> : null}
            {c.image_url || c.gif_url ? (
              <Image className="cmt-img" src={(c.image_url || c.gif_url)!} alt="" width={480} height={480} style={{ height: "auto" }} sizes="70vw" />
            ) : null}
            {menuFor === c.id ? (
              <div className="cmt-menu" role="menu">
                {c.content ? <button type="button" role="menuitem" onClick={() => copy(c)}>Copy</button> : null}
                {c.is_own_reply && !c.id.startsWith("tmp-") ? <button type="button" role="menuitem" className="danger" onClick={() => { setMenuFor(null); remove(c); }}>Delete</button> : null}
                <button type="button" role="menuitem" onClick={() => setMenuFor(null)}>Cancel</button>
              </div>
            ) : null}
            <div className="cmt-actions">
              <span className="cmt-time">{c.time_ago || "just now"}</span>
              {depth === 0 ? (
                <button onClick={() => { if (!user) onNeedAuth(); else setReplyTo(replyTo?.id === c.id ? null : c); }}>
                  {replyTo?.id === c.id ? "Cancel" : "Reply"}
                </button>
              ) : null}
              {depth === 0 && isOwner && !c.id.startsWith("tmp-") ? (
                <button className={c.pinned ? "on" : ""} onClick={() => pin(c)}>{c.pinned ? "Unpin" : "Pin"}</button>
              ) : null}
            </div>
          </div>
          <button className={`cmt-like${c.liked_by_me ? " on" : ""}`} onClick={() => like(c)} aria-label="Like comment">
            <Heart filled={c.liked_by_me} />
            <span>{c.likes_count || ""}</span>
          </button>
        </div>
        {depth === 0 && c.replies.length > 0 ? (
          <button className="cmt-toggle" onClick={() => setOpen((o) => ({ ...o, [c.id]: !o[c.id] }))}>
            <i aria-hidden />
            {expanded ? "Hide" : `View ${c.replies.length} ${c.replies.length === 1 ? "reply" : "replies"}`}
            <span className={expanded ? "up" : ""}><ChevronDown /></span>
          </button>
        ) : null}
        {depth === 0 && expanded ? c.replies.map((r) => row(r, 1)) : null}
      </div>
    );
  };

  const count = items?.length ?? 0;
  const addEmoji = (e: string) => setText((t) => (t + e).slice(0, 500));

  return (
    <>
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet tall cmt-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <span className="sheet-handle" aria-hidden />
        <div className="cmt-top">
          <span />
          <h3>{count} {count === 1 ? "comment" : "comments"}</h3>
          <button onClick={onClose} aria-label="Close"><Close /></button>
        </div>
        <div className="cmt-sort">
          <button className={sort === "new" ? "on" : ""} onClick={() => setSort("new")}>Newest</button>
          <button className={sort === "top" ? "on" : ""} onClick={() => setSort("top")}>Top</button>
        </div>

        <div className="cmt-list">
          {items === null ? <p className="muted center">Loading…</p> : null}
          {focus && "gone" in focus ? <p className="muted center cmt-gone">That comment was deleted.</p> : null}
          {items && sorted.length === 0 ? (
            <div className="cmt-empty">
              <span><MessageSquareMore size={28} strokeWidth={1.5} aria-hidden /></span>
              <b>Be the first to break the silence</b>
            </div>
          ) : null}
          {sorted.map((c) => row(c))}
        </div>

        <form className="cmt-form" onSubmit={send}>
          {replyTo ? (
            <div className="replying">
              <Reply />
              <span>Replying to <b>{replyTo.anonymous_name || "Anonymous"}</b></span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply"><Close /></button>
            </div>
          ) : null}
          {picker ? (
            <div className="emoji-grid">
              {EMOJI.map((e) => <button type="button" key={e} onClick={() => addEmoji(e)}>{e}</button>)}
            </div>
          ) : (
            <div className="quick-react">
              {QUICK.map((e) => <button type="button" key={e} onClick={() => addEmoji(e)}>{e}</button>)}
            </div>
          )}
          {gifOpen && TENOR ? (
            <div className="gif-pop">
              <input value={gifQ} onChange={(e) => setGifQ(e.target.value)} placeholder="Search GIFs" aria-label="Search GIFs" />
              <div className="gif-grid">
                {gifLoading && gifs.length === 0 ? <p className="muted center">Loading…</p> : null}
                {!gifLoading && gifs.length === 0 ? <p className="muted center">No GIFs found.</p> : null}
                {gifs.map((g) => (
                  <button type="button" key={g.id} onClick={() => send(undefined, { gif_url: g.full })}>
                    <Image src={g.tiny} alt="" width={100} height={100} />
                  </button>
                ))}
              </div>
              <small className="gif-by">via Tenor</small>
            </div>
          ) : null}
          {!user ? (
            <div className="cmt-join">
              <p>Join the thread. Your name stays hidden.</p>
              <div>
                <Link href={`/signup?next=${encodeURIComponent(next)}`} className="pill">Join for free</Link>
                <Link href={`/login?next=${encodeURIComponent(next)}`} className="pill ghost">Log in</Link>
              </div>
            </div>
          ) : rec ? (
            <div className="cmt-input cmt-rec">
              <button type="button" className="emoji-toggle" onClick={cancelRec} aria-label="Cancel recording"><Close /></button>
              <span className="rec-dot" aria-hidden />
              <span className="rec-time">{mmss(recSecs)} <small>/ {mmss(MAX_VOICE)}</small></span>
              <button type="button" className="pill" onClick={stopRec}>Send</button>
            </div>
          ) : (
            <div className="cmt-input">
              <div className="cmt-field">
                <input
                  value={text}
                  maxLength={500}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={replyTo ? "Add reply..." : "Add comment..."}
                />
                <button type="button" className="emoji-toggle at" onClick={() => setText((t) => (t + "@").slice(0, 500))} aria-label="Mention someone">@</button>
                <button type="button" className="emoji-toggle" onClick={() => { if (!user) onNeedAuth(); else fileRef.current?.click(); }} disabled={busy} aria-label="Add a photo"><ImageIcon /></button>
                {TENOR ? <button type="button" className={`emoji-toggle${gifOpen ? " on" : ""}`} onClick={() => { setGifOpen((g) => !g); setPicker(false); }} aria-label="Add a GIF"><Gif /></button> : null}
                <button type="button" className={`emoji-toggle${picker ? " on" : ""}`} onClick={() => { setPicker((p) => !p); setGifOpen(false); }} aria-label="Emoji"><Smile /></button>
                <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickImage} />
              </div>
              {text.trim() ? (
                <button className="pill send" disabled={busy} aria-label="Post comment"><Send /></button>
              ) : (
                <button type="button" className="pill mic" onClick={startRec} disabled={busy} aria-label="Record a voice note"><Mic /></button>
              )}
            </div>
          )}
          {error ? <div className="err">{error}</div> : null}
          {notice ? <div className="cmt-notice" role="status">{notice}</div> : null}
        </form>
      </div>
    </div>
    {who?.user_id ? (
      <AuthorSheet
        post={{ id: who.id, user_id: who.user_id, anonymous_name: who.anonymous_name, avatar_url: who.avatar_url ?? null } as unknown as Post}
        onClose={() => setWho(null)}
        onLinkUp={() => linkUpWith(who)}
        ask
      />
    ) : null}
    {knockUi}
    </>
  );
}