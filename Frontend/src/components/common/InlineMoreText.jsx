/** Caption whose first line is big (up to the first Enter, else the first line on screen), then `lines` lines ending in an inline "… more"
 * ("less" when open). What fits is measured from a hidden full layout. Same as Web Slide.tsx. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { splitHook } from '../../utils/captionHook';
import { hasMarks, parseMarks, sliceSegs } from '../../utils/captionMarks';
import Marks from './Marks';
import { FirstLineProbe, splitFirstLine } from './FirstLine';

const SUFFIX_ROOM = 7;   // characters given up for "… more"
const STEP = 6;          // further trim per re-check
const HOOK_MAX_LINES = 2;
// No clear first sentence: the opening words in the serif (same size), sharing the line.
const INLINE_HOOK = { lineHeight: 21 };

const tidy = (s) => s.replace(/[\s.,;:!?-]+$/, '');

function trimTo(text, len) {
  let cut = Math.max(0, len);
  const space = text.lastIndexOf(' ', cut);
  if (space > cut - 14 && space > 0) cut = space;   // end on a whole word when one is close
  return tidy(text.slice(0, cut));
}

export default function InlineMoreText({ text, style, moreStyle, hookStyle, lines = 3, expanded = false, marked = false }) {
  // Admin captions with *bold* / _italic_ use exactly that formatting instead of the automatic hook.
  const segs = useMemo(() => (marked && hasMarks(text) ? parseMarks(text) : null), [marked, text]);
  const enter = useMemo(() => (hookStyle && !segs ? splitHook(text) : null), [hookStyle, text, segs]);
  // No Enter: the first line on screen is the big part, found by a hidden copy in the big style.
  const needLine = !!hookStyle && !segs && !enter && !!text?.trim();
  const [line, setLine] = useState(undefined);
  const parts = useMemo(
    () => enter || (needLine && line !== undefined ? splitFirstLine(text.trim(), line) : null),
    [enter, needLine, line, text],
  );
  const ready = !needLine || line !== undefined;
  // undefined = measuring, null = fits, { hook, rest, budget } = cut
  const [short, setShort] = useState(undefined);
  useEffect(() => { setShort(undefined); setLine(undefined); }, [text]);
  // a new width (rotation, split screen) means a new fit
  const width = useRef(0);
  const onLayout = useCallback((e) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (width.current && Math.abs(w - width.current) > 1) { setShort(undefined); setLine(undefined); }
    width.current = w;
  }, []);

  const onMeasure = useCallback((e) => {
    const laid = e.nativeEvent.lines || [];
    // how many laid-out lines the hook (plus its line break) takes
    let hookLines = 0;
    if (parts && !parts.inline) {
      let acc = 0;
      for (const l of laid) {
        if (acc >= parts.hook.length + 1) break;
        acc += l.text.length;
        hookLines += 1;
      }
    }
    // `lines` in all, the headline included; the last one ends in "… more".
    const budget = lines;
    if (laid.length <= budget) { setShort(null); return; }
    if (parts && hookLines > HOOK_MAX_LINES) {
      // the hook alone is too long: cut the hook itself
      const head = laid.slice(0, HOOK_MAX_LINES).map((l) => l.text).join('');
      setShort({ hook: trimTo(head, head.length - SUFFIX_ROOM), rest: '', budget: HOOK_MAX_LINES });
      return;
    }
    const head = laid.slice(0, budget).map((l) => l.text).join('');
    const body = parts ? head.slice(parts.hook.length + (parts.rest ? 1 : 0)) : head;
    setShort({ hook: parts ? parts.hook : '', rest: trimTo(body, body.length - SUFFIX_ROOM), budget });
  }, [parts, lines]);

  // The visible version re-checks itself: if "… more" still wrapped, trim a bit more.
  const onVisibleLayout = useCallback((e) => {
    if (!short || expanded) return;
    if ((e.nativeEvent.lines || []).length <= short.budget) return;
    if (short.rest.length > STEP) setShort({ ...short, rest: trimTo(short.rest, short.rest.length - STEP) });
    else if (short.hook.length > STEP) setShort({ ...short, hook: trimTo(short.hook, short.hook.length - STEP), rest: '' });
  }, [short, expanded]);

  const full = segs ? <Marks segs={segs} /> : parts
    ? <><Text style={[hookStyle, parts.inline && INLINE_HOOK]}>{parts.hook}{parts.rest ? (parts.inline ? ' ' : '\n') : ''}</Text>{parts.rest}</>
    : text;

  return (
    <View onLayout={onLayout}>
      {needLine && line === undefined && <FirstLineProbe text={text.trim()} style={[style, hookStyle]} onLine={setLine} />}
      {/* hidden full copy at the same width, only for measuring */}
      {short === undefined && ready && (
        <Text style={[style, s.measure]} onTextLayout={onMeasure} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {full}
        </Text>
      )}
      {short && !expanded ? (
        <Text style={style} onTextLayout={onVisibleLayout}>
          {short.hook ? <Text style={[hookStyle, parts?.inline && INLINE_HOOK]}>{short.rest ? `${short.hook}${parts?.inline ? ' ' : '\n'}` : `${short.hook}…`}</Text> : null}
          {short.rest ? (segs ? <><Marks segs={sliceSegs(segs, short.rest.length)} />…</> : `${short.rest}…`) : ''}{' '}<Text style={moreStyle}>more</Text>
        </Text>
      ) : short && expanded ? (
        <Text style={style}>
          {full}{' '}<Text style={moreStyle}>less</Text>
        </Text>
      ) : (
        // measuring (first frame) or it fits: clamp so it never overflows meanwhile
        <Text style={style} numberOfLines={short === null ? undefined : lines}>{full}</Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  measure: { position: 'absolute', left: 0, right: 0, opacity: 0 },
});
