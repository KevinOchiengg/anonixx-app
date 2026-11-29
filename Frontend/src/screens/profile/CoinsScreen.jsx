/** Coins & Premium: balance, coin packs (pay method picked after a pack), premium, history. */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import {
  ArrowLeft,
  ArrowUpRight,
  Coins,
  Crown,
  CreditCard,
  Flame,
  Gift,
  ShoppingBag,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react-native';
import { useDispatch, useSelector } from 'react-redux';

import {
  fetchBalance,
  fetchTransactions,
  fetchGeoConfig,
} from '../../store/slices/coinsSlice';
import MpesaPaymentSheet       from '../../components/payments/MpesaPaymentSheet';
import StripePaymentSheet      from '../../components/payments/StripePaymentSheet';
import { payIn, LINKUP_COST } from '../../utils/knock';
import { HIT_SLOP, rf, rp, rs } from '../../utils/responsive';
import { API_BASE_URL } from '../../config/api';
import { SvgXml } from 'react-native-svg';
import { THEME } from '../../utils/theme';
import { PAY_LOGOS } from '../../components/payments/payLogos';

// ─── Static maps ─────────────────────────────────────────────────────────────
const REASON_META = {
  welcome_bonus:    { icon: Gift,        color: '#a855f7', label: 'Welcome bonus'    },
  daily_login:      { icon: Flame,       color: '#f59e0b', label: 'Daily streak'     },
  streak_milestone: { icon: TrendingUp,  color: '#22c55e', label: 'Streak milestone' },
  referral_bonus:   { icon: Users,       color: '#3b82f6', label: 'Referral'         },
  milestone:        { icon: Zap,         color: '#FF634A', label: 'Achievement'      },
  iap_purchase:     { icon: ShoppingBag, color: '#22c55e', label: 'Top up'           },
  mpesa_purchase:   { icon: ShoppingBag, color: '#22c55e', label: 'Top up'           },
  stripe_purchase:  { icon: CreditCard,  color: '#635BFF', label: 'Top up'           },
  connect_unlock:   { icon: Zap,         color: '#ef4444', label: 'Connect unlock'   },
  drop_reveal:      { icon: Zap,         color: '#ef4444', label: 'Drop reveal'      },
  circle_entry:     { icon: Zap,         color: '#ef4444', label: 'Circle entry'     },
  streak_freeze:    { icon: Zap,         color: '#ef4444', label: 'Streak freeze'    },
  drop_revenue_share: { icon: Coins,      color: '#22c55e', label: 'Earned — someone unlocked you' },
  withdrawal_request: { icon: ArrowUpRight, color: '#f59e0b', label: 'Withdrawal to M-Pesa' },
};

// ─── Transaction row ──────────────────────────────────────────────────────────
const TransactionRow = React.memo(({ item }) => {
  const meta   = REASON_META[item.reason] ?? { icon: Coins, color: THEME.textSub, label: item.reason };
  const Icon   = meta.icon;
  const isEarn = item.amount > 0;

  const dateStr = useMemo(() => {
    try {
      return new Date(item.created_at).toLocaleDateString(undefined, {
        month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
      });
    } catch {
      return '';
    }
  }, [item.created_at]);

  return (
    <View style={txStyles.row}>
      <View style={[txStyles.iconWrap, { backgroundColor: meta.color + '22' }]}>
        <Icon size={rs(18)} color={meta.color} />
      </View>
      <View style={txStyles.info}>
        <Text style={txStyles.desc} numberOfLines={1}>{item.description}</Text>
        <Text style={txStyles.date}>{dateStr}</Text>
      </View>
      <Text style={[txStyles.amount, isEarn ? txStyles.earn : txStyles.spend]}>
        {isEarn ? '+' : ''}{item.amount}
      </Text>
    </View>
  );
});

const txStyles = StyleSheet.create({
  row: {
    flexDirection:     'row',
    alignItems:        'center',
    paddingHorizontal: rp(16),
    paddingVertical:   rp(12),
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
  },
  iconWrap: {
    width:          rs(38),
    height:         rs(38),
    borderRadius:   rs(12),
    alignItems:     'center',
    justifyContent: 'center',
    marginRight:    rp(12),
  },
  info:   { flex: 1 },
  desc:   { color: THEME.text,    fontSize: rf(13), fontWeight: '600' },
  date:   { color: THEME.textSub, fontSize: rf(11), marginTop: rp(2) },
  amount: { fontSize: rf(15), fontWeight: '800', minWidth: rs(48), textAlign: 'right' },
  earn:   { color: THEME.success },
  spend:  { color: THEME.error },
});

// ─── What a pack buys ─────────────────────────────────────────────────────────
const POST_COST = 3;
function perk(coins) {
  const links = Math.floor(coins / LINKUP_COST);
  if (links > 0) return `${links} link up${links > 1 ? 's' : ''}`;
  const posts = Math.floor(coins / POST_COST);
  return `${posts} post${posts > 1 ? 's' : ''}`;
}

// ─── Balance hero ─────────────────────────────────────────────────────────────
const WalletHero = React.memo(({ balance }) => (
  <LinearGradient colors={['#2a1420', '#0b0f18']} style={hStyles.hero} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }}>
    <Text style={hStyles.eyebrow}>YOUR COINS</Text>
    <View style={hStyles.balanceRow}>
      <Coins size={rs(30)} color={THEME.gold} />
      <Text style={hStyles.balance}>{balance.toLocaleString()}</Text>
    </View>
    <Text style={hStyles.tagline}>Coins open doors.</Text>
  </LinearGradient>
));

// ─── Coin packs ───────────────────────────────────────────────────────────────
const PackGrid = React.memo(({ packages, onPick }) => (
  <View style={hStyles.section}>
    <Text style={hStyles.title}>Get coins</Text>
    <View style={hStyles.packs}>
      {(packages || []).map((p) => (
        <TouchableOpacity key={p.id} style={[hStyles.pack, p.tag && hStyles.packHot]} onPress={() => onPick(p)} activeOpacity={0.85}>
          {p.tag ? <Text style={hStyles.packTag}>{p.tag}</Text> : null}
          <Text style={hStyles.packCoins}>{p.coins}</Text>
          <Text style={hStyles.packLabel}>coins</Text>
          <Text style={hStyles.packPerk}>{perk(p.coins)}</Text>
          <View style={hStyles.packBuy}><Text style={hStyles.packPrice}>{p.display_price}</Text></View>
        </TouchableOpacity>
      ))}
    </View>
  </View>
));

// ─── Premium ──────────────────────────────────────────────────────────────────
const PremiumCard = React.memo(({ user, price, onPress }) => {
  const until = user?.premium_until
    ? new Date(user.premium_until).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })
    : null;
  return (
    <TouchableOpacity style={hStyles.section} onPress={onPress} disabled={!price} activeOpacity={0.88}>
      <LinearGradient colors={['rgba(251,191,36,0.22)', 'rgba(255,99,74,0.10)', THEME.surface]} style={hStyles.prem} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
        <Crown size={rs(26)} color={THEME.gold} strokeWidth={2} />
        <View style={{ flex: 1 }}>
          <Text style={hStyles.premTitle}>{user?.is_premium ? "You're premium" : 'Premium'}</Text>
          <Text style={hStyles.premSub}>{user?.is_premium && until ? `Until ${until}. A new plan adds time.` : '30 days'}</Text>
        </View>
        {price ? <View style={hStyles.premCta}><Text style={hStyles.premCtaText}>{price}</Text></View> : null}
      </LinearGradient>
    </TouchableOpacity>
  );
});

// ─── Pay method picker (after a pack is chosen) ───────────────────────────────
function methods(showMpesa) {
  return [
    ...(showMpesa ? [{ id: 'mpesa', name: 'M-Pesa', logos: ['mpesa'], on: true }] : []),
    { id: 'card', name: 'Card', logos: ['visa', 'mastercard', 'amex'], on: true },
    { id: 'paypal', name: 'PayPal', logos: ['paypal'], on: false },
  ];
}

const PayMethodSheet = React.memo(({ title, showMpesa, onPick, onClose }) => (
  <Modal visible={!!title} transparent animationType="slide" onRequestClose={onClose}>
    <Pressable style={hStyles.backdrop} onPress={onClose}>
      <Pressable style={hStyles.sheet} onPress={() => {}}>
        <View style={hStyles.grab} />
        <Text style={hStyles.sheetTitle}>{title}</Text>
        <Text style={hStyles.sheetSub}>Choose how to pay</Text>
        {methods(showMpesa).map((m) => (
          <TouchableOpacity key={m.id} style={[hStyles.method, !m.on && { opacity: 0.5 }]} disabled={!m.on} onPress={() => onPick(m.id)} activeOpacity={0.85}>
            <View style={{ flex: 1 }}>
              <Text style={hStyles.methodName}>{m.name}</Text>
              {!m.on && <Text style={hStyles.methodSoon}>Soon</Text>}
            </View>
            <View style={hStyles.logos}>
              {m.logos.map((l) => (
                <View key={l} style={hStyles.logo}><SvgXml xml={PAY_LOGOS[l]} width="100%" height="100%" /></View>
              ))}
            </View>
          </TouchableOpacity>
        ))}
      </Pressable>
    </Pressable>
  </Modal>
));

const hStyles = StyleSheet.create({
  hero: {
    marginHorizontal: rp(16), marginTop: rp(8), borderRadius: rs(20), alignItems: 'center',
    paddingVertical: rp(28), borderWidth: 1, borderColor: 'rgba(255,99,74,0.25)',
  },
  eyebrow: { color: THEME.textSub, fontSize: rf(10), fontWeight: '700', letterSpacing: 2, marginBottom: rp(8) },
  balanceRow: { flexDirection: 'row', alignItems: 'center', gap: rs(10) },
  balance: {
    color: THEME.gold, fontSize: rf(48), fontWeight: '900', includeFontPadding: false,
    fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif',
  },
  tagline: { color: THEME.text, fontSize: rf(17), fontStyle: 'italic', marginTop: rp(6), fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif' },
  section: { marginHorizontal: rp(16), marginTop: rp(22) },
  title: { color: THEME.text, fontSize: rf(15), fontWeight: '700', marginBottom: rp(12) },
  packs: { flexDirection: 'row', gap: rp(12) },
  pack: {
    flex: 1, alignItems: 'center', paddingTop: rp(22), paddingBottom: rp(14), paddingHorizontal: rp(12),
    borderRadius: rs(18), backgroundColor: THEME.surface, borderWidth: 1, borderColor: THEME.border,
  },
  packHot: {
    borderColor: THEME.primary,
    ...Platform.select({
      ios: { shadowColor: THEME.primary, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.25, shadowRadius: 14 },
      android: { elevation: 6 },
    }),
  },
  packTag: {
    position: 'absolute', top: rp(-10), color: '#fff', fontSize: rf(11), fontWeight: '800', overflow: 'hidden',
    backgroundColor: THEME.primary, paddingHorizontal: rp(10), paddingVertical: rp(3), borderRadius: rs(20),
  },
  packCoins: { color: THEME.text, fontSize: rf(38), fontWeight: '900', includeFontPadding: false },
  packLabel: { color: THEME.textSub, fontSize: rf(13) },
  packPerk: { color: THEME.primary, fontSize: rf(12), fontWeight: '700', marginTop: rp(6) },
  packBuy: { alignSelf: 'stretch', alignItems: 'center', marginTop: rp(12), paddingVertical: rp(9), borderRadius: rs(20), backgroundColor: THEME.primary },
  packPrice: { color: '#fff', fontSize: rf(14), fontWeight: '800' },
  prem: {
    flexDirection: 'row', alignItems: 'center', gap: rp(12), padding: rp(16), borderRadius: rs(20),
    borderWidth: 1, borderColor: 'rgba(251,191,36,0.4)',
  },
  premTitle: { color: THEME.text, fontSize: rf(17), fontWeight: '800' },
  premSub: { color: THEME.textSub, fontSize: rf(12), marginTop: rp(2) },
  premCta: { paddingHorizontal: rp(14), paddingVertical: rp(8), borderRadius: rs(20), backgroundColor: THEME.gold },
  premCtaText: { color: '#1a1200', fontSize: rf(13), fontWeight: '800' },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: {
    backgroundColor: THEME.background, borderTopLeftRadius: rs(24), borderTopRightRadius: rs(24),
    padding: rp(20), paddingBottom: rp(32), gap: rp(10), borderWidth: 1, borderColor: THEME.border,
  },
  grab: { alignSelf: 'center', width: rs(40), height: rs(4), borderRadius: rs(2), backgroundColor: THEME.border, marginBottom: rp(6) },
  sheetTitle: { color: THEME.text, fontSize: rf(18), fontWeight: '800' },
  sheetSub: { color: THEME.textSub, fontSize: rf(13), marginBottom: rp(4) },
  method: {
    flexDirection: 'row', alignItems: 'center', gap: rp(10), padding: rp(14), borderRadius: rs(14),
    backgroundColor: THEME.surface, borderWidth: 1, borderColor: THEME.border,
  },
  methodName: { color: THEME.text, fontSize: rf(15), fontWeight: '700' },
  methodSoon: { color: THEME.textSub, fontSize: rf(11), marginTop: rp(2) },
  logos: { flexDirection: 'row', gap: rp(6) },
  logo: { width: rs(46), height: rs(30), paddingHorizontal: rp(6), paddingVertical: rp(4), backgroundColor: '#fff', borderRadius: rs(6) },
});

// ─── Screen ───────────────────────────────────────────────────────────────────
export default function CoinsScreen({ navigation, route }) {
  // Sent here by a Knock that was short on coins: once the top-up lands, walk them in.
  const knockFor = route?.params?.knockFor || null;
  const walking = React.useRef(false);
  const dispatch = useDispatch();
  const { balance, transactions, loading, geoConfig } =
    useSelector((state) => state.coins);
  const user = useSelector((state) => state.auth.user);

  const [mpesaVisible,  setMpesaVisible]  = useState(false);
  const [stripeVisible, setStripeVisible] = useState(false);
  const [choice, setChoice] = useState(null);   // { pack } or { plan }, waiting for a pay method
  const [packId, setPackId] = useState(null);   // pack handed to the payment sheet
  const [plan, setPlan] = useState(null);

  useEffect(() => {
    dispatch(fetchBalance());
    dispatch(fetchTransactions());
    dispatch(fetchGeoConfig());
    fetch(`${API_BASE_URL}/api/v1/premium/plans`)
      .then((r) => r.json()).then((d) => setPlan(d?.plans?.[0] || null)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!knockFor || walking.current || (balance ?? 0) < (knockFor.cost || LINKUP_COST)) return;
    walking.current = true;
    payIn(knockFor.id, !!knockFor.viaProfile, !!knockFor.ask).then((r) => {
      if (r.connectionId) navigation.replace('DropChat', { connectionId: r.connectionId, linkedUp: !!r.fresh });
      else if (r.pending) navigation.goBack();
      else walking.current = false;
    });
  }, [knockFor, balance, navigation]);

  const refreshWallet = useCallback(() => {
    dispatch(fetchBalance());
    dispatch(fetchTransactions());
  }, [dispatch]);

  const planPrice = plan ? (geoConfig?.show_mpesa ? `KES ${plan.kes}` : plan.usd_display) : null;
  const sheetTitle = choice?.pack
    ? `${choice.pack.coins} coins · ${choice.pack.display_price}`
    : choice?.plan ? `Premium · ${planPrice}` : null;

  const pickMethod = useCallback((m) => {
    const c = choice;
    setChoice(null);
    if (c?.plan) {
      navigation.navigate('Premium', { planId: c.plan.id, method: m, price: planPrice });
      return;
    }
    setPackId(c?.pack?.id || null);
    if (m === 'mpesa') setMpesaVisible(true);
    else if (m === 'card') setStripeVisible(true);
  }, [choice, navigation, planPrice]);

  const renderTransaction = useCallback(({ item }) => (
    <TransactionRow item={item} />
  ), []);

  const keyExtractor = useCallback((item, index) => item._id ?? String(index), []);

  const ListHeader = useMemo(() => (
    <>
      {!!knockFor && (
        <View style={styles.knockBanner}>
          <Text style={styles.knockBannerText}>
            {knockFor.ask
              ? `Top up ${knockFor.cost || LINKUP_COST} coins to send your request${knockFor.name ? ` to ${knockFor.name}` : ''}. Coins leave only if they let you in.`
              : `Top up ${knockFor.cost || LINKUP_COST} coins to link up${knockFor.name ? ` with ${knockFor.name}` : ''}. You go straight in once it's paid.`}
          </Text>
        </View>
      )}
      <WalletHero balance={balance} />
      <PackGrid packages={geoConfig?.packages} onPick={(p) => setChoice({ pack: p })} />
      <PremiumCard user={user} price={planPrice} onPress={() => setChoice({ plan })} />
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Transaction History</Text>
        <Text style={styles.sectionSub}>{transactions.length} records</Text>
      </View>
    </>
  ), [balance, user, geoConfig, transactions.length, knockFor, plan, planPrice]);

  const ListEmpty = useMemo(() => (
    <View style={styles.emptyWrap}>
      <Coins size={rs(40)} color={THEME.border} />
      <Text style={styles.emptyTitle}>Nothing spent or earned yet</Text>
      <Text style={styles.emptySub}>
        Top up to get started.
      </Text>
    </View>
  ), []);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      {/* Nav bar */}
      <View style={styles.navbar}>
        {navigation?.canGoBack?.() ? (
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            hitSlop={HIT_SLOP}
            style={styles.backBtn}
            activeOpacity={0.7}
          >
            <ArrowLeft size={rs(20)} color={THEME.text} />
          </TouchableOpacity>
        ) : <View style={styles.backBtn} />}
        <Text style={styles.navTitle}>Coins & Premium</Text>
        <View style={styles.backBtn} />
      </View>

      <FlatList
        data={transactions}
        keyExtractor={keyExtractor}
        renderItem={renderTransaction}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={loading ? null : ListEmpty}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        removeClippedSubviews
        initialNumToRender={15}
        maxToRenderPerBatch={10}
        windowSize={5}
        updateCellsBatchingPeriod={50}
      />

      <PayMethodSheet title={sheetTitle} showMpesa={!!geoConfig?.show_mpesa} onPick={pickMethod} onClose={() => setChoice(null)} />

      {geoConfig?.show_mpesa && (
        <MpesaPaymentSheet
          visible={mpesaVisible}
          onClose={() => { setMpesaVisible(false); refreshWallet(); }}
          packages={geoConfig.packages}
          initialPackage={packId}
        />
      )}
      <StripePaymentSheet
        visible={stripeVisible}
        onClose={() => { setStripeVisible(false); refreshWallet(); }}
        packages={geoConfig?.packages}
        initialPackage={packId}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  knockBanner: { marginHorizontal: 16, marginTop: 8, marginBottom: 4, padding: 14, borderRadius: 14, backgroundColor: 'rgba(255,99,74,0.12)', borderWidth: 1, borderColor: 'rgba(255,99,74,0.35)' },
  knockBannerText: { color: THEME.text, fontSize: rf(14), fontWeight: '600', lineHeight: rf(20) },
  container: { flex: 1, backgroundColor: 'transparent' },
  navbar: {
    flexDirection:     'row',
    alignItems:        'center',
    justifyContent:    'space-between',
    paddingHorizontal: rp(16),
    paddingVertical:   rp(12),
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
  },
  navTitle: {
    color:      THEME.text,
    fontSize:   rf(17),
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif',
  },
  backBtn: {
    width:           rs(36),
    height:          rs(36),
    alignItems:      'center',
    justifyContent:  'center',
  },
  sectionHeader: {
    flexDirection:     'row',
    alignItems:        'center',
    justifyContent:    'space-between',
    paddingHorizontal: rp(16),
    paddingTop:        rp(20),
    paddingBottom:     rp(8),
  },
  sectionTitle: {
    color:         THEME.text,
    fontSize:      rf(15),
    fontWeight:    '700',
    letterSpacing: 0.2,
  },
  sectionSub: { color: THEME.textSub, fontSize: rf(12) },
  listContent: { paddingBottom: rp(32) },
  emptyWrap: {
    alignItems:        'center',
    paddingTop:        rp(48),
    paddingHorizontal: rp(40),
  },
  emptyTitle: {
    color:        THEME.textSub,
    fontSize:     rf(16),
    fontWeight:   '600',
    marginTop:    rp(12),
    marginBottom: rp(6),
  },
  emptySub: {
    color:      THEME.textSub,
    fontSize:   rf(13),
    textAlign:  'center',
    lineHeight: rf(20),
    opacity:    0.7,
  },
});
