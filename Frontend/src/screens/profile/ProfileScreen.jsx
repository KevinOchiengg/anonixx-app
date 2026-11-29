import React, { useEffect, useState } from 'react'
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  ArrowLeft, Settings, Edit, ChevronRight, LayoutList,
} from 'lucide-react-native';
import { useDispatch, useSelector } from 'react-redux'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Avatar from '../../components/common/Avatar'
import { THEME } from '../../utils/theme'
import { API_BASE_URL } from '../../config/api'

export default function ProfileScreen({ navigation }) {
  const dispatch = useDispatch()
  const { user } = useSelector((state) => state.auth)

  // Real post/reaction counts — was hardcoded (42/328) before the dashboard existed.
  const [postCount, setPostCount] = useState(null)
  const [reactionCount, setReactionCount] = useState(null)

  useEffect(() => {
    ;(async () => {
      try {
        const token   = await AsyncStorage.getItem('token')
        const headers = token ? { Authorization: `Bearer ${token}` } : {}
        const res     = await fetch(`${API_BASE_URL}/api/v1/drops/mine?limit=1`, { headers })
        if (res.ok) {
          const data = await res.json()
          setPostCount(data.total_posts ?? 0)
          setReactionCount(data.total_likes ?? 0)
        }
      } catch {
        // silent — stat cards just show 0 if this fails, not worth a toast
      }
    })()
  }, [dispatch])

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          {navigation.canGoBack() && (
            <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12} accessibilityLabel="Back">
              <ArrowLeft size={24} color={THEME.text} />
            </TouchableOpacity>
          )}
          <Text style={styles.headerTitle}>Profile</Text>
        </View>
        <TouchableOpacity onPress={() => navigation.navigate('Settings')}>
          <Settings size={24} color='#ffffff' />
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scrollView}>
        <View style={styles.profileHeader}>
          <TouchableOpacity
            activeOpacity={user?.is_admin ? 0.75 : 1}
            disabled={!user?.is_admin}
            onPress={() => navigation.navigate('AdminDashboard')}
            style={{ alignItems: 'center' }}
          >
            <Avatar
              uri={user?.avatar_url}
              size={100}
              name={user?.username || user?.anonymous_name}
              seed={user?.id}
              gender={user?.gender}
            />
            <Text style={styles.username}>
              {user?.username || user?.anonymous_name}
            </Text>
            {user?.is_admin && (
              <Text style={{ color: THEME.primary, fontSize: 12, fontWeight: '600', marginTop: 4 }}>
                Admin dashboard ›
              </Text>
            )}
          </TouchableOpacity>
          {user?.bio && <Text style={styles.bio}>{user.bio}</Text>}
        </View>

        <View style={styles.statsContainer}>
          <View style={styles.statCard}>
            <Text style={styles.statNumber}>{postCount ?? '—'}</Text>
            <Text style={styles.statLabel}>Drops</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statNumber}>{reactionCount ?? '—'}</Text>
            <Text style={styles.statLabel}>Reactions</Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.dashboardCard}
          onPress={() => navigation.navigate('MyPosts')}
          activeOpacity={0.85}
        >
          <View style={styles.dashboardIconWrap}>
            <LayoutList size={20} color={THEME.primary} strokeWidth={2} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.dashboardTitle}>My Posts</Text>
            <Text style={styles.dashboardSubtitle}>Views, edits and boosts</Text>
          </View>
          <ChevronRight size={20} color={THEME.textMuted} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.editButton}
          onPress={() => navigation.navigate('EditProfile')}
        >
          <Edit size={20} color='#ffffff' />
          <Text style={styles.editButtonText}>Edit Profile</Text>
        </TouchableOpacity>

      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerTitle: { fontSize: 24, fontWeight: 'bold', color: THEME.text },
  scrollView: { flex: 1 },
  profileHeader: { alignItems: 'center', paddingVertical: 32 },
  username: {
    fontSize: 24,
    fontWeight: 'bold',
    color: THEME.text,
    marginTop: 16,
  },
  bio: {
    fontSize: 14,
    color: THEME.textSecondary,
    marginTop: 8,
    textAlign: 'center',
    paddingHorizontal: 32,
  },
  statsContainer: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  statCard: {
    flex: 1,
    backgroundColor: THEME.surface,
    borderRadius: 12,
    padding: 16,
    marginHorizontal: 4,
    alignItems: 'center',
  },
  statNumber: { fontSize: 24, fontWeight: 'bold', color: THEME.text },
  statLabel: { fontSize: 12, color: THEME.textSecondary, marginTop: 4 },
  dashboardCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.surface,
    marginHorizontal: 16,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    gap: 12,
  },
  dashboardIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: THEME.primary + '1a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dashboardTitle: { color: THEME.text, fontSize: 15, fontWeight: '700' },
  dashboardSubtitle: { color: THEME.textSecondary, fontSize: 12, marginTop: 2 },
  editButton: {
    backgroundColor: THEME.surface,
    marginHorizontal: 16,
    borderRadius: 12,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 32,
  },
  editButtonText: {
    color: THEME.text,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
})
