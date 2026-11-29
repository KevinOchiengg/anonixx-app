"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { api, compact } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import AppShell from "./AppShell";
import { LayoutList, Settings } from "lucide-react";
import MenuList from "./MenuList";
import AuthorAvatar from "@/components/AuthorAvatar";

function Inner() {
  const { user } = useAuth();
  const [posts, setPosts] = useState<number | null>(null);
  const [likes, setLikes] = useState<number | null>(null);

  useEffect(() => {
    api<{ total_posts: number; total_likes: number }>("/drops/mine?limit=1")
      .then((r) => { setPosts(r.total_posts); setLikes(r.total_likes); })
      .catch(() => { setPosts(0); setLikes(0); });
  }, []);

  if (!user) return null;
  const name = user.anonymous_name || user.username || "You";

  return (
    <div className="pad prof">
      <div className="prof-top">
        <div className="prof-avatar">
          {user.avatar_url ? <Image src={user.avatar_url} alt="" width={84} height={84} /> : <AuthorAvatar seed={user.id} name={name} gender={user.gender} size={84} />}
        </div>
        <strong>{name}</strong>
        <small>{user.email}</small>
        {user.bio ? <p className="prof-bio">{user.bio}</p> : null}
      </div>

      <div className="prof-stats">
        <div><b>{posts === null ? "–" : compact(posts)}</b><span>Posts</span></div>
        <div><b>{likes === null ? "–" : compact(likes)}</b><span>Likes</span></div>
      </div>

      <Link href="/profile/edit" className="btn ghost prof-edit">Edit profile</Link>

      <MenuList items={[{ href: "/my-posts", Icon: LayoutList, tone: "rose", title: "My posts", sub: "Views, edits and boosts" }]} />
    </div>
  );
}

export default function ProfilePage() {
  return <AppShell title="You" back="/settings" right={<Link href="/settings" aria-label="Settings" className="u-icon"><Settings size={19} strokeWidth={2} aria-hidden /></Link>}><Inner /></AppShell>;
}
