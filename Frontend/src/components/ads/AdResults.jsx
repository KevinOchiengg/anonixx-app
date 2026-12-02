/** An ad's results: views and taps by area, and by version when it has more than one. Totals only.
 * Used by My ads and the admin ad cards. Web twin: Web/components/ads/AdResults.tsx. */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { rp, rf, FONT, RADIUS } from '../../utils/responsive';
import { adsCall } from '../../utils/adsApi';
import T from '../../utils/theme';

const Row = ({ a, b, c, win }) => (
  <View style={s.row}>
    <Text style={[s.cell, s.first, win && s.win]} numberOfLines={1}>{a}</Text>
    <Text style={[s.cell, win && s.win]}>{b}</Text>
    <Text style={[s.cell, win && s.win]}>{c}</Text>
  </View>
);

export default function AdResults({ path }) {
  const [r, setR] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { adsCall(path).then(setR).catch((e) => setErr(e.message)); }, [path]);
  if (err) return <Text style={s.muted}>{err}</Text>;
  if (!r) return <ActivityIndicator color={T.primary} />;
  const best = r.versions.length ? Math.max(...r.versions.map((v) => v.tap_rate)) : -1;
  return (
    <View style={s.box}>
      {r.versions.length ? (
        <>
          <Text style={s.h}>Versions</Text>
          {r.versions.map((v) => (
            <Row key={v.name} a={`${v.name} · ${v.title.split('\n')[0]}`} b={`${v.views.toLocaleString()} views`} c={`${v.tap_rate}%`} win={v.views > 0 && v.tap_rate === best} />
          ))}
        </>
      ) : null}
      <Text style={s.h}>Where people saw it</Text>
      {r.places.length
        ? r.places.map((p) => <Row key={p.label} a={p.label} b={`${p.views.toLocaleString()} views`} c={`${p.taps} taps`} />)
        : <Text style={s.muted}>No views yet.</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  box: { gap: rp(6), padding: rp(12), borderRadius: RADIUS.md, backgroundColor: T.surfaceAlt },
  h: { color: T.textMuted, fontSize: rf(11), fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', marginTop: rp(2) },
  row: { flexDirection: 'row', gap: rp(10), paddingVertical: rp(5), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: T.border },
  cell: { color: T.textSecondary, fontSize: rf(12) },
  first: { flex: 1, color: T.text },
  win: { color: T.primary, fontWeight: '800' },
  muted: { color: T.textMuted, fontSize: FONT.xs },
});
