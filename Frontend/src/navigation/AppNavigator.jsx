import { useEffect } from 'react';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../config/api';
import { useAuth } from '../context/AuthContext';
import AppLoadingScreen from '../components/common/AppLoadingScreen';
import { AdultsOnlyWall } from '../components/feed/AgeQuestion';
import { useAdultAnswer } from '../utils/adultAnswer';

// One loading screen until both fonts and the session check finish.
function Loading() {
  return <AppLoadingScreen />;
}

import ChangePasswordScreen from '../screens/profile/ChangePasswordScreen';
import DeleteAccountScreen from '../screens/settings/DeleteAccountScreen';
import CoinsScreen from '../screens/profile/CoinsScreen';
import ReferralScreen from '../screens/profile/ReferralScreen';
import LegalScreen from '../screens/settings/LegalScreen';
import BlockListScreen from '../screens/settings/BlockListScreen';
import ModerationHistoryScreen from '../screens/settings/ModerationHistoryScreen';
import FeedLocationScreen from '../screens/settings/FeedLocationScreen';
import EditProfileScreen from '../screens/profile/EditProfileScreen';
import DashboardScreen from '../screens/profile/DashboardScreen';
import PremiumScreen from '../screens/profile/PremiumScreen';
import SavedPostsScreen from '../screens/feed/SavedPostsScreen';
import MyPostsScreen from '../screens/profile/MyPostsScreen';
import SettingsScreen from '../screens/settings/SettingsScreen';
import DropChatScreen from '../screens/drops/DropChatScreen';
import ChatInfoScreen from '../screens/rooms/ChatInfoScreen';
import ArchivedChatsScreen from '../screens/rooms/ArchivedChatsScreen';
import ChatMediaScreen from '../screens/rooms/ChatMediaScreen';
import UnlockWaitingScreen from '../screens/drops/UnlockWaitingScreen';
import UnlockRequestsScreen from '../screens/drops/UnlockRequestsScreen';
import RoomScreen from '../screens/drops/RoomScreen';
import LiveRoomScreen from '../screens/lives/LiveRoomScreen';
import GoLiveScreen from '../screens/lives/GoLiveScreen';
import LiveEarningsScreen from '../screens/lives/LiveEarningsScreen';
import ProfileScreen from '../screens/profile/ProfileScreen';
import DropCallScreen from '../screens/drops/DropCallScreen';
import IncomingCallOverlay from '../components/calls/IncomingCallOverlay';
import CallReturnBar from '../components/calls/CallReturnBar';
import AdminDashboardScreen from '../screens/admin/AdminDashboardScreen';
import AdminUsersScreen from '../screens/admin/AdminUsersScreen';
import AdminModerationScreen from '../screens/admin/AdminModerationScreen';
import AdminMediaReviewScreen from '../screens/admin/AdminMediaReviewScreen';
import AdminControlScreen from '../screens/admin/AdminControlScreen';
import AdminDeceptionReportsScreen from '../screens/admin/AdminDeceptionReportsScreen';
import AdminAdsScreen from '../screens/admin/AdminAdsScreen';
import AdminAdvertisersScreen from '../screens/admin/AdminAdvertisersScreen';
import AdminCaptionAiScreen from '../screens/admin/AdminCaptionAiScreen';
import AdminLiveScreen from '../screens/admin/AdminLiveScreen';
import AdsManagerScreen from '../screens/ads/AdsManagerScreen';
import AdminPostsScreen from '../screens/admin/AdminPostsScreen';
import StudioScreen from '../screens/admin/studio/StudioScreen';
import AdminLinkupsScreen from '../screens/admin/AdminLinkupsScreen';
import AdminRefundsScreen from '../screens/admin/AdminRefundsScreen';
import AdminSupportScreen from '../screens/admin/AdminSupportScreen';
import AdminSearchScreen from '../screens/admin/AdminSearchScreen';
import SupportChatScreen from '../screens/support/SupportChatScreen';
import DropsComposeScreen from '../screens/drops/DropsComposeScreen';
import DropsRecordScreen from '../screens/drops/DropsRecordScreen';
import DropsPublishScreen from '../screens/drops/DropsPublishScreen';
import WhatsAppSendScreen from '../screens/drops/WhatsAppSendScreen';
import AuthNavigator from './AuthNavigator';
import TabNavigator from './TabNavigator';
import { withBackdrop } from '../components/common/CoralBackdrop';
import { openActivity } from '../utils/activity';

const Stack = createStackNavigator();

// ─── Deep links ─────────────────────────────────────────────────
//   anonixx://drops/new → DropsCompose     anonixx://drops/voice → DropsRecord
//   anonixx://drops/publish → DropsPublish
const linking = {
  prefixes: [
    'anonixx://',
    'https://anonixx.com',
    'https://www.anonixx.com',
  ],
  config: {
    screens: {
      Main: { screens: { Feed: { screens: { FeedSwipe: 'drop/:dropId' } }, Activity: 'activity' } },
      DropChat:              'drop-chat/:connectionId',
      UnlockRequestsScreen:  'unlock-requests',
      Room:                  'room/:userId',
      LiveEarnings:          'lives/earnings',
      Profile:               'profile',
      LiveRoom:              'lives/:liveId',
      DropsCompose:          'drops/new',
      DropsRecord:           'drops/voice',
      DropsPublish:          'drops/publish',
      AdsManager:            'ads-manager',
      // PayPal redirect deep links (used by InternationalPaymentSheet WebBrowser flow)
      // These are caught by WebBrowser.openAuthSessionAsync and don't need screen handlers
    },
  },
};

let Notifications = null;
try { Notifications = require('expo-notifications'); } catch { /* not available */ }

const navigationRef = createNavigationContainerRef();
let pendingNav = null;   // a call answered from the lock screen can arrive before navigation is ready
const navigateRoot = (name, params) => {
  if (navigationRef.isReady()) navigationRef.navigate(name, params);
  else pendingNav = [name, params];
};

// Push taps: Accept on a link up accepts and opens the chat; a Knock opens requests; a Let In
// opens their Room; mutual opens the chat.
async function handleNotificationResponse(response) {
  const data = response?.notification?.request?.content?.data || {};
  const go = (name, params) => { if (navigationRef.isReady()) navigationRef.navigate(name, params); };
  if (response.actionIdentifier === 'accept' && data.request_id) {
    try {
      const token = await AsyncStorage.getItem('token');
      const res = await fetch(`${API_BASE_URL}/api/v1/unlock-requests/${data.request_id}/accept`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.connection_id) return go('DropChat', { connectionId: body.connection_id });
    } catch { /* fall through to the inbox */ }
    return go('UnlockRequestsScreen');
  }
  const chat = typeof data.url === 'string' && data.url.match(/^\/chat\/([^/?#]+)/);
  if (chat) return go('DropChat', { connectionId: chat[1] });
  // Let In: the owner's Room, which plays the "You're inside" entrance.
  const room = typeof data.url === 'string' && data.url.match(/^\/room\/([^/?#]+)/);
  if (room) return go('Room', { userId: room[1] });
  if (typeof data.url === 'string' && data.url.startsWith('/drop/')) {
    if (navigationRef.isReady()) openActivity(navigationRef, data.url);
    return undefined;
  }
  if (data.type === 'linkup_request') return go('UnlockRequestsScreen');
  if (data.type === 'live' && data.live_id) return go('LiveRoom', { liveId: data.live_id });
  if (data.type === 'live_payout') return go('LiveEarnings');
  return undefined;
}

export default function AppNavigator({ fontsReady }) {
  const { loading: authLoading, isAuthenticated } = useAuth();
  const adultAnswer = useAdultAnswer();
  const loading = authLoading || !fontsReady || adultAnswer === undefined;

  useEffect(() => {
    if (!Notifications) return undefined;
    const sub = Notifications.addNotificationResponseReceivedListener(handleNotificationResponse);
    return () => sub.remove();
  }, []);

  // Cold start from a notification: handle it once the stack is mounted.
  const onReady = () => {
    if (pendingNav) {
      const [name, params] = pendingNav;
      pendingNav = null;
      navigationRef.navigate(name, params);
    }
    Notifications?.getLastNotificationResponseAsync?.()
      .then((r) => { if (r) handleNotificationResponse(r); })
      .catch(() => {});
  };

  if (!loading && !isAuthenticated && adultAnswer === 'no') return <AdultsOnlyWall />;

  return (
    <NavigationContainer linking={linking} ref={navigationRef} onReady={onReady}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {/* No login gate: everyone lands on the feed; auth screens are under "AuthNav". */}
        {loading
          ? <Stack.Screen name="Splash" component={withBackdrop(Loading, { brand: false })} />
          : <Stack.Screen name="Main" component={TabNavigator} />
        }
        {/* Keep accessible for deep links */}
        <Stack.Screen name="AuthNav" component={AuthNavigator} />
        <Stack.Screen name="Premium" component={withBackdrop(PremiumScreen)} />
        <Stack.Screen name="DropChat" component={withBackdrop(DropChatScreen, { brand: false })} />
        <Stack.Screen name="ChatInfo" component={withBackdrop(ChatInfoScreen)} />
        <Stack.Screen name="ArchivedChats" component={withBackdrop(ArchivedChatsScreen)} />
        <Stack.Screen name="ChatMedia" component={withBackdrop(ChatMediaScreen)} />
        <Stack.Screen name="DropsCompose" component={withBackdrop(DropsComposeScreen)} />
        <Stack.Screen name="DropsRecord" component={withBackdrop(DropsRecordScreen, { brand: false })} />
        <Stack.Screen name="DropsPublish" component={withBackdrop(DropsPublishScreen)} />
        <Stack.Screen name="WhatsAppSend" component={withBackdrop(WhatsAppSendScreen)} />
        <Stack.Screen name="UnlockWaitingScreen" component={withBackdrop(UnlockWaitingScreen)} />
        <Stack.Screen name="UnlockRequestsScreen" component={withBackdrop(UnlockRequestsScreen)} />
        <Stack.Screen name="Room" component={withBackdrop(RoomScreen, { brand: false })} />
        <Stack.Screen name="LiveRoom" component={LiveRoomScreen} options={{ gestureEnabled: false }} />
        <Stack.Screen name="GoLive" component={withBackdrop(GoLiveScreen)} />
        <Stack.Screen name="LiveEarnings" component={withBackdrop(LiveEarningsScreen)} />
        <Stack.Screen name="Profile" component={withBackdrop(ProfileScreen)} />
        {/* Calls open from anywhere (the incoming call screen, the Live tab). */}
        <Stack.Screen name="DropCall" component={withBackdrop(DropCallScreen, { brand: false })} options={{ gestureEnabled: false }} />
        <Stack.Screen name="AdminDashboard"  component={withBackdrop(AdminDashboardScreen)} />
        <Stack.Screen name="AdminUsers"      component={withBackdrop(AdminUsersScreen)} />
        <Stack.Screen name="AdminModeration" component={withBackdrop(AdminModerationScreen)} />
        <Stack.Screen name="AdminMediaReview" component={withBackdrop(AdminMediaReviewScreen)} />
        <Stack.Screen name="AdminControl" component={withBackdrop(AdminControlScreen)} />
        <Stack.Screen name="AdminDeceptionReports" component={withBackdrop(AdminDeceptionReportsScreen)} />
        <Stack.Screen name="AdminAds"        component={withBackdrop(AdminAdsScreen)} />
        <Stack.Screen name="AdminAdvertisers" component={withBackdrop(AdminAdvertisersScreen)} />
        <Stack.Screen name="AdminCaptionAi" component={withBackdrop(AdminCaptionAiScreen)} />
        <Stack.Screen name="AdminLive" component={withBackdrop(AdminLiveScreen)} />
        <Stack.Screen name="AdsManager"      component={withBackdrop(AdsManagerScreen)} />
        <Stack.Screen name="AdminPosts"      component={withBackdrop(AdminPostsScreen)} />
        <Stack.Screen name="Studio"          component={withBackdrop(StudioScreen)} />
        <Stack.Screen name="AdminLinkups"    component={withBackdrop(AdminLinkupsScreen)} />
        <Stack.Screen name="AdminRefunds"    component={withBackdrop(AdminRefundsScreen)} />
        <Stack.Screen name="AdminSupport"    component={withBackdrop(AdminSupportScreen)} />
        <Stack.Screen name="AdminSearch"     component={withBackdrop(AdminSearchScreen)} />
        <Stack.Screen name="SupportChat"     component={withBackdrop(SupportChatScreen, { brand: false })} />
        {/* Accessible from HamburgerMenu across all tabs */}
        <Stack.Screen name="Settings"       component={withBackdrop(SettingsScreen)} />
        <Stack.Screen name="EditProfile"    component={withBackdrop(EditProfileScreen)} />
        <Stack.Screen name="Dashboard"      component={withBackdrop(DashboardScreen)} />
        <Stack.Screen name="ChangePassword" component={withBackdrop(ChangePasswordScreen)} />
        <Stack.Screen name="DeleteAccount"  component={withBackdrop(DeleteAccountScreen)} />
        <Stack.Screen name="SavedDrops"     component={withBackdrop(SavedPostsScreen)} />
        <Stack.Screen name="MyPosts" component={withBackdrop(MyPostsScreen)} />
        <Stack.Screen name="Coins"          component={withBackdrop(CoinsScreen)} />
        <Stack.Screen name="Referral"       component={withBackdrop(ReferralScreen)} />
        <Stack.Screen name="Legal"          component={withBackdrop(LegalScreen)} />
        <Stack.Screen name="BlockList"          component={withBackdrop(BlockListScreen)} />
        <Stack.Screen name="ModerationHistory"  component={withBackdrop(ModerationHistoryScreen)} />
        <Stack.Screen name="FeedLocation"       component={withBackdrop(FeedLocationScreen)} />
      </Stack.Navigator>
      {!loading && <CallReturnBar navigationRef={navigationRef} />}
      {!loading && <IncomingCallOverlay navigate={navigateRoot} />}
    </NavigationContainer>
  );
}
