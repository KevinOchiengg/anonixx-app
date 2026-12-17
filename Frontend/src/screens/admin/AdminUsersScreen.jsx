/** Find and manage users: ban, verify, admin rights, coin adjustments. */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity, TouchableWithoutFeedback,
  ActivityIndicator, ScrollView,
} from 'react-native';
import { Alert, prompt } from '../../utils/confirm';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Search, ShieldCheck, ShieldOff, BadgeCheck, Coins, Trash2, X, ChevronDown, ChevronUp,
} from 'lucide-react-native';

import { rs, rf, rp, SPACING, FONT, RADIUS, HIT_SLOP, BUTTON_HEIGHT } from '../../utils/responsive';
import { useToast } from '../../components/ui/Toast';
import { API_BASE_URL } from '../../config/api';
import T from '../../utils/theme';
import { AdminHeader, AllClear } from './adminShared';

const FILTERS = [['', 'All'], ['verified', 'Verified'], ['premium', 'Premium'], ['banned', 'Banned'], ['admins', 'Admins']];

// One labelled action in the expanded panel.
const ActionBtn = ({ icon: Icon, label, onPress, danger, on }) => (
  <TouchableOpacity onPress={onPress} activeOpacity={0.8} style={[s.actBtn, danger && s.actBtnDanger]}>
    <Icon size={rs(14)} color={danger ? '#EF4444' : on ? T.primary : T.textSecondary} />
    <Text style={[s.actText, danger && s.actTextDanger]}>{label}</Text>
  </TouchableOpacity>
);

// Collapsed: name, facts and a Manage toggle. Open: the actions stacked
// one per line under the row (same as the web admin Users page).
const UserRow = React.memo(({ item, isSuper, open, onToggle, onBan, onVerify, onAdmin, onAdjustCoins, onDelete }) => (
  <View style={[s.userCard, open && s.userCardOpen]}>
    <TouchableOpacity style={s.userTop} onPress={() => onToggle(item.id)} activeOpacity={0.8} accessibilityState={{ expanded: open }}>
      <View style={{ flex: 1 }}>
        <Text style={s.userName}>{item.anonymous_name || item.username || item.email}</Text>
        <Text style={s.userMeta}>
          {item.email} · {item.coin_balance} coins
          {item.is_super_admin ? ' · super admin' : item.is_admin ? ' · admin' : ''}
          {item.is_verified ? ' · verified' : ''}
          {!item.is_active ? ' · BANNED' : ''}
        </Text>
      </View>
      <View style={s.manage}>
        <Text style={s.manageText}>Manage</Text>
        {open ? <ChevronUp size={rs(14)} color={T.textSecondary} /> : <ChevronDown size={rs(14)} color={T.textSecondary} />}
      </View>
    </TouchableOpacity>

    {open && (
      // Swallows taps on the list itself so only taps outside it fold it back.
      <View style={s.menu} onStartShouldSetResponder={() => true}>
        <View style={s.menuHead}>
          <Text style={s.menuTitle}>ACTIONS</Text>
          <TouchableOpacity onPress={() => onToggle(item.id)} hitSlop={HIT_SLOP} accessibilityLabel="Close">
            <X size={rs(16)} color={T.textSecondary} />
          </TouchableOpacity>
        </View>
        <ActionBtn icon={ShieldOff} label={item.is_active ? 'Ban' : 'Unban'} onPress={() => onBan(item)} on={!item.is_active} />
        <ActionBtn icon={BadgeCheck} label={item.is_verified ? 'Unverify' : 'Verify'} onPress={() => onVerify(item)} on={item.is_verified} />
        {isSuper && (
          <>
            <ActionBtn icon={Coins} label="Coins" onPress={() => onAdjustCoins(item)} />
            <ActionBtn icon={ShieldCheck} label={item.is_admin ? 'Remove admin' : 'Make admin'} onPress={() => onAdmin(item)} on={item.is_admin} />
            <ActionBtn icon={Trash2} label="Delete" onPress={() => onDelete(item)} danger />
          </>
        )}
      </View>
    )}
  </View>
));

export default function AdminUsersScreen({ navigation, route }) {
  const isSuper = !!route.params?.isSuper;
  const { showToast } = useToast();
  const [users, setUsers]     = useState([]);
  const [query, setQuery]     = useState('');
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId]   = useState(null); // the one user whose actions are expanded
  const toggleOpen = useCallback((id) => setOpenId((cur) => (cur === id ? null : id)), []);
  const searchTimer = useRef(null);

  const authHeaders = useCallback(async () => {
    const token = await AsyncStorage.getItem('token');
    return { Authorization: `Bearer ${token}` };
  }, []);

  // Pages of 50; more load as you scroll to the bottom.
  const [hasMore, setHasMore] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const lastSearch = useRef('');
  const [status, setStatus] = useState('');
  const [total, setTotal] = useState(null);
  const statusRef = useRef('');
  const loadUsers = useCallback(async (search = lastSearch.current) => {
    setLoading(true);
    lastSearch.current = search;
    try {
      const headers = await authHeaders();
      const params = new URLSearchParams({ limit: '50' });
      if (search.trim()) params.set('search', search.trim());
      if (statusRef.current) params.set('status', statusRef.current);
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/users?${params}`, { headers });
      if (res.ok) { const d = await res.json(); setUsers(d.users || []); setTotal(d.total ?? null); setHasMore((d.users || []).length < (d.total || 0)); }
    } catch {
      showToast({ type: 'error', message: 'Could not load users.' });
    } finally {
      setLoading(false);
    }
  }, [authHeaders, showToast]);

  const loadMore = useCallback(async () => {
    if (!hasMore || moreBusy || loading) return;
    setMoreBusy(true);
    try {
      const headers = await authHeaders();
      const params = new URLSearchParams({ limit: '50', skip: String(users.length) });
      if (lastSearch.current.trim()) params.set('search', lastSearch.current.trim());
      if (statusRef.current) params.set('status', statusRef.current);
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/users?${params}`, { headers });
      if (res.ok) {
        const d = await res.json();
        const next = d.users || [];
        setUsers((u) => [...u, ...next.filter((x) => !u.some((y) => y.id === x.id))]);
        setHasMore(next.length > 0 && users.length + next.length < (d.total || 0));
      }
    } catch {} finally { setMoreBusy(false); }
  }, [hasMore, moreBusy, loading, users.length, authHeaders]);

  useEffect(() => { loadUsers(''); }, [loadUsers]);

  const pickStatus = useCallback((k) => {
    statusRef.current = k;
    setStatus(k);
    loadUsers();
  }, [loadUsers]);

  const handleSearchChange = useCallback((text) => {
    setQuery(text);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => loadUsers(text), 350);
  }, [loadUsers]);

  const patchUser = useCallback(async (userId, path) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/users/${userId}/${path}`, {
        method: 'PATCH',
        headers: await authHeaders(),
      });
      const data = await res.json();
      if (res.ok) {
        setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, ...data } : u)));
      } else {
        showToast({ type: 'error', message: data.detail || 'Action failed.' });
      }
    } catch {
      showToast({ type: 'error', message: 'Action failed. Try again.' });
    }
  }, [authHeaders, showToast]);

  const handleBan = useCallback((user) => patchUser(user.id, 'ban'), [patchUser]);
  const handleVerify = useCallback((user) => patchUser(user.id, 'verify'), [patchUser]);
  const handleAdmin = useCallback((user) => patchUser(user.id, 'admin'), [patchUser]);

  const doDelete = useCallback(async (user) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/users/${user.id}`, {
        method: 'DELETE',
        headers: await authHeaders(),
      });
      const data = await res.json();
      if (res.ok) {
        setUsers((prev) => prev.filter((u) => u.id !== user.id));
        showToast({ type: 'success', message: `Deleted. ${data.drops_deleted} posts removed.` });
      } else {
        showToast({ type: 'error', message: data.detail || 'Could not delete user.' });
      }
    } catch {
      showToast({ type: 'error', message: 'Could not delete user. Try again.' });
    }
  }, [authHeaders, showToast]);

  const handleDelete = useCallback((user) => {
    Alert.alert(
      'Delete this user?',
      `${user.anonymous_name || user.email} and all their posts are removed permanently.`,
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => doDelete(user) }],
    );
  }, [doDelete]);

  const handleAdjustCoins = useCallback(async (user) => {
    const v = await prompt({
      title: `Coins for ${user.anonymous_name || user.email}`,
      message: `Balance: ${user.coin_balance}. A negative amount takes coins away.`,
      icon: 'coins',
      confirmLabel: 'Apply',
      fields: [
        { name: 'amount', label: 'Amount', type: 'number', placeholder: 'e.g. 50 or -20', maxLength: 7 },
        { name: 'reason', label: 'Reason (shown in their history)', placeholder: 'Refund for a failed Link Up', maxLength: 120 },
      ],
      validate: ({ amount, reason }) => (
        !/^-?\d+$/.test(amount) || Number(amount) === 0 ? "Enter a whole number that isn't zero."
          : !reason ? 'A reason is required.' : null
      ),
    });
    if (!v) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/admin/users/${user.id}/coins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ amount: Number(v.amount), reason: v.reason }),
      });
      const data = await res.json();
      if (res.ok) {
        setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, coin_balance: data.new_balance } : u)));
        showToast({ type: 'success', message: `New balance: ${data.new_balance} coins.` });
      } else {
        showToast({ type: 'error', message: data.detail || 'Could not adjust coins.' });
      }
    } catch {
      showToast({ type: 'error', message: 'Could not adjust coins. Try again.' });
    }
  }, [authHeaders, showToast]);

  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      <AdminHeader title="Users" sub={total != null ? `${total.toLocaleString()} people. Tap one to ban, verify or adjust coins.` : 'Find anyone by email or name.'} onBack={() => navigation.goBack()} />

      <View style={s.searchRow}>
        <Search size={rs(15)} color={T.textMuted} />
        <TextInput
          value={query}
          onChangeText={handleSearchChange}
          placeholder="Email, username or anonymous name"
          placeholderTextColor={T.textMuted}
          style={s.searchInput}
          autoCapitalize="none"
        />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipBar} contentContainerStyle={s.chips}>
        {FILTERS.map(([k, l]) => (
          <TouchableOpacity key={k} style={[s.chip, status === k && s.chipOn]} onPress={() => pickStatus(k)} hitSlop={HIT_SLOP} accessibilityState={{ selected: status === k }}>
            <Text style={[s.chipText, status === k && s.chipTextOn]}>{l}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* A tap anywhere outside the open user's actions folds them back. */}
      <TouchableWithoutFeedback onPress={() => setOpenId(null)} accessible={false}>
      <View style={{ flex: 1 }}>
      {loading ? (
        <View style={s.centered}><ActivityIndicator color={T.primary} size="large" /></View>
      ) : (
        <FlatList
          data={users}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListFooterComponent={moreBusy ? <ActivityIndicator color={T.primary} style={{ marginVertical: 16 }} /> : null}
          keyExtractor={(u) => u.id}
          extraData={openId}
          renderItem={({ item }) => (
            <UserRow
              item={item}
              isSuper={isSuper}
              open={openId === item.id}
              onToggle={toggleOpen}
              onDelete={handleDelete}
              onBan={handleBan}
              onVerify={handleVerify}
              onAdmin={handleAdmin}
              onAdjustCoins={handleAdjustCoins}
            />
          )}
          contentContainerStyle={s.listContent}
          onScrollBeginDrag={() => setOpenId(null)}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<AllClear text="No one matches. Try another name or filter." />}
        />
      )}
      </View>
      </TouchableWithoutFeedback>

    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SPACING.md, paddingVertical: rp(12),
    borderBottomWidth: 1, borderBottomColor: T.border,
  },
  headerBtn: { padding: rp(4), width: rs(28) },
  headerTitle: { fontSize: FONT.md, fontWeight: '700', color: T.text, fontFamily: 'PlayfairDisplay-Bold' },

  searchRow: {
    flexDirection: 'row', alignItems: 'center', gap: rp(8),
    marginHorizontal: SPACING.md, marginTop: SPACING.sm,
    backgroundColor: T.surface, borderRadius: RADIUS.md, borderWidth: 1, borderColor: T.border,
    paddingHorizontal: rp(12), height: rs(40),
  },
  searchInput: { flex: 1, color: T.text, fontSize: FONT.sm },

  listContent: { padding: SPACING.md, gap: rp(8), paddingBottom: rs(40) },
  chipBar: { flexGrow: 0, marginTop: rp(10) },
  chips: { gap: rp(6), paddingHorizontal: SPACING.md },
  chip: { height: rs(36), paddingHorizontal: rp(14), borderRadius: 999, justifyContent: 'center', backgroundColor: T.surface },
  chipOn: { backgroundColor: T.primaryDim },
  chipText: { fontSize: rf(13), color: T.textSecondary, fontFamily: 'DMSans-SemiBold' },
  chipTextOn: { color: T.primary, fontFamily: 'DMSans-Bold' },
  emptyText: { color: T.textMuted, fontSize: FONT.sm, textAlign: 'center', marginTop: rs(40) },

  userCard: {
    backgroundColor: T.surface, borderRadius: RADIUS.md, borderWidth: 1, borderColor: T.border, padding: rp(12),
  },
  userCardOpen: { borderColor: T.borderStrong },
  userTop: { flexDirection: 'row', alignItems: 'center', gap: rp(10) },
  userName: { fontSize: FONT.sm, fontWeight: '700', color: T.text },
  userMeta: { fontSize: rf(10), color: T.textMuted, marginTop: rp(2) },
  manage: {
    flexDirection: 'row', alignItems: 'center', gap: rp(4),
    paddingHorizontal: rp(10), paddingVertical: rp(6), borderRadius: RADIUS.full, borderWidth: 1, borderColor: T.borderStrong,
  },
  manageText: { fontSize: rf(12), fontWeight: '700', color: T.text },
  menu: { marginTop: rp(12), paddingTop: rp(8), borderTopWidth: 1, borderTopColor: T.border },
  menuHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: rp(4), paddingBottom: rp(4) },
  menuTitle: { fontSize: rf(10), fontWeight: '800', letterSpacing: 0.8, color: T.textMuted },
  actBtn: { flexDirection: 'row', alignItems: 'center', gap: rp(10), paddingVertical: rp(11), paddingHorizontal: rp(4) },
  actBtnDanger: { marginTop: rp(4), borderTopWidth: 1, borderTopColor: T.border },
  actText: { fontSize: FONT.sm, fontWeight: '600', color: T.text },
  actTextDanger: { color: '#EF4444' },
});
