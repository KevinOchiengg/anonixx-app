"use client";
import { Check } from "lucide-react";
import type { Poll } from "@/lib/api";
import { stripMarks } from "@/lib/captionMarks";

const GENDER = { female: "Women", male: "Men" } as const;
const FEW_VOTES = 10;

export default function PollView({ poll, content, onVote, onUndo }: { poll: Poll; content: string; onVote: (i: number) => void; onUndo?: () => void }) {
  const voted = poll.voted_option !== null;
  const mine = voted ? poll.options[poll.voted_option!]?.percent ?? 0 : 0;
  const question = stripMarks(poll.question || "").trim();
  const showQ = question && question !== stripMarks(content).trim();

  return (
    <div className="poll">
      {showQ ? <div className="poll-q">{question}</div> : null}
      {poll.images?.length ? <Picture poll={poll} onVote={onVote} /> : poll.options.map((o, i) => (
        <button
          key={i}
          className={poll.voted_option === i ? "picked" : ""}
          disabled={voted}
          onClick={() => onVote(i)}
          style={voted ? ({ "--pct": `${o.percent ?? 0}%` } as React.CSSProperties) : undefined}
        >
          <span>{poll.voted_option === i ? <i className="poll-tick"><Check strokeWidth={3} aria-hidden /></i> : null}{o.text}</span>
          {voted ? <em>{o.percent ?? 0}%</em> : null}
        </button>
      ))}
      {voted ? (
        <>
          <p className="poll-total">
            {poll.total_votes < FEW_VOTES ? "You're one of the first to vote." : (
              <><b>{poll.total_votes.toLocaleString()} votes</b> · You&apos;re with the <em>{mine}%</em></>
            )}
            {onUndo ? <button type="button" className="poll-undo" onClick={onUndo}>Undo</button> : null}
          </p>
          {poll.by_gender?.length ? (
            <div className="poll-split">
              <small>How they voted</small>
              {poll.by_gender.map((g) => (
                <div key={g.gender}><b>{GENDER[g.gender]}</b><span>{poll.options[g.option]?.text}</span><em>{g.percent}%</em></div>
              ))}
            </div>
          ) : null}
        </>
      ) : poll.images?.length ? <p className="poll-hint">Tap a side to vote.</p> : null}
    </div>
  );
}

function Picture({ poll, onVote }: { poll: Poll; onVote: (i: number) => void }) {
  const voted = poll.voted_option !== null;
  const [a, b] = poll.images!;
  return (
    <div className={`poll-pic${voted ? " voted" : ""}${b ? "" : " one"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {b ? null : <img className="whole" src={a} alt="" />}
      {poll.options.slice(0, 2).map((o, i) => (
        <button key={i} type="button" className={`side${poll.voted_option === i ? " picked" : voted ? " dim" : ""}`}
          disabled={voted} onClick={() => onVote(i)} aria-label={`Vote ${o.text}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {b ? <img src={i ? b : a} alt="" loading="lazy" /> : null}
          {voted ? (
            <span className="res"><b>{o.percent ?? 0}%</b><small>{o.text}</small></span>
          ) : <span className="lbl">{o.text}</span>}
          {poll.voted_option === i ? <i className="poll-tick"><Check strokeWidth={3} aria-hidden /></i> : null}
        </button>
      ))}
      {voted ? null : <span className="or" aria-hidden>or</span>}
    </div>
  );
}
