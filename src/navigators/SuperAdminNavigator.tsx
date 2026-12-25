// ═══════════════════════════════════════════════════════
// FinMatrix — Super Admin Navigator (Bottom Tabs)
// QuickBooks-inspired platform control panel
// ═══════════════════════════════════════════════════════

import React, { useEffect, useState } from 'react';
import { AppState, View, Text, StyleSheet } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import type { NavigatorScreenParams } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import SuperAdminDashboardScreen from '../screens/SuperAdmin/SuperAdminDashboardScreen';
import CompaniesStackNavigator, {
  type CompaniesStackParamList,
} from './CompaniesStackNavigator';
import LaunchQueuesScreen from '../screens/SuperAdmin/Launch/LaunchQueuesScreen';
import ApplicationsStackNavigator, {
  type ApplicationsStackParamList,
} from './ApplicationsStackNavigator';
import { getApplicationCounts } from '../networks/launch/applicationsNetwork';
import { countNewDemoRequests, getTrialCounts } from '../networks/launch/launchNetwork';
import MoreStackNavigator, { type MoreStackParamList } from './MoreStackNavigator';
import { THEME } from '../theme';

/**
 * Companies is a NESTED NAVIGATOR now, and its entry is typed to say so.
 *
 * That matters at every call site: navigating to the tab with bare params
 * delivers them to the navigator rather than to a screen, and they vanish.
 * Anything wanting the list filtered has to name the screen:
 *
 *   navigate('Companies', { screen: 'CompanyList', params: { filter } })
 *
 * NavigatorScreenParams is what makes the compiler enforce that, instead of
 * the `as any` casts the dashboard used to reach these tabs through.
 */
export type SuperAdminTabParamList = {
  Dashboard: undefined;
  Companies: NavigatorScreenParams<CompaniesStackParamList> | undefined;
  Applications: NavigatorScreenParams<ApplicationsStackParamList> | undefined;
  Queues: { view?: 'starting' | 'held' | 'ending' } | undefined;
  /** Demo requests, settings, and in a build that sells, payments and plans. */
  More: NavigatorScreenParams<MoreStackParamList> | undefined;
};

const Tab = createBottomTabNavigator<SuperAdminTabParamList>();

// ── Tab icon + label map ──────────────────────────────
const TAB_CONFIG: Record<string, { icon: string; label: string }> = {
  Dashboard: { icon: 'grid', label: 'Dashboard' },
  Companies: { icon: 'briefcase', label: 'Companies' },
  Applications: { icon: 'clipboard', label: 'Applications' },
  Queues: { icon: 'gift', label: 'Trials' },
  More: { icon: 'menu', label: 'More' },
};

// ── Custom Tab Bar Icon ───────────────────────────────
const TabIcon: React.FC<{
  routeName: string;
  focused: boolean;
  color: string;
}> = ({ routeName, focused, color }) => {
  const cfg = TAB_CONFIG[routeName] ?? { icon: 'circle', label: routeName };
  return (
    <View style={[TS.iconWrap, focused && TS.iconWrapActive]}>
      <Feather name={cfg.icon as any} size={20} color={color} />
    </View>
  );
};

/**
 * What waits on a person: new applications (testers left out), trials held
 * for review, and demo requests nobody has answered (on More). Trials in their
 * review window start by themselves and are not counted. Polled every minute while the app is in front; a failed poll keeps
 * the last numbers rather than clearing them.
 */
const useQueueBadges = () => {
  const [badges, setBadges] = useState<{ applications?: number; held?: number; demos?: number }>({});
  useEffect(() => {
    let live = true;
    const poll = () => {
      if (AppState.currentState !== 'active') return;
      void Promise.allSettled([getApplicationCounts(), getTrialCounts(), countNewDemoRequests()]).then(
        ([apps, trials, demos]) => {
          if (!live) return;
          setBadges(prev => ({
            applications: apps.status === 'fulfilled' ? apps.value.submitted : prev.applications,
            held: trials.status === 'fulfilled' ? trials.value.heldTrials : prev.held,
            demos: demos.status === 'fulfilled' ? demos.value : prev.demos,
          }));
        },
      );
    };
    poll();
    const t = setInterval(poll, 60_000);
    const sub = AppState.addEventListener('change', s => s === 'active' && poll());
    return () => {
      live = false;
      clearInterval(t);
      sub.remove();
    };
  }, []);
  return badges;
};

const badge = (n: number | undefined) => (n && n > 0 ? (n > 99 ? '99+' : n) : undefined);

/**
 * The bar is sized from what it holds: each tab pads 5 above and below an
 * icon (28) and a label (1 + 16), and the bar adds 4 above and below and a
 * hairline. The phone's own inset (gesture bar, home indicator) goes under
 * that, not into it. A fixed 62 shaved the bottom off every label.
 */
const TAB_CONTENT_HEIGHT = 5 + 28 + 1 + 16 + 5;
const TAB_BAR_PADDING = 4;

const SuperAdminNavigator: React.FC = () => {
  const badges = useQueueBadges();
  const insets = useSafeAreaInsets();
  const tabBarStyle = [
    TS.tabBar,
    {
      height: TAB_CONTENT_HEIGHT + TAB_BAR_PADDING * 2 + 1 + insets.bottom,
      paddingBottom: TAB_BAR_PADDING + insets.bottom,
    },
  ];
  return (
  <Tab.Navigator
    id="SuperAdminTabs"
    screenOptions={({ route }) => ({
      headerShown: false,
      tabBarIcon: ({ focused, color }) => (
        <TabIcon routeName={route.name} focused={focused} color={color} />
      ),
      tabBarLabel: ({ color }) => (
        // Five tabs share a phone's width: a long label shrinks to fit on one
        // line rather than wrapping under its icon.
        <Text style={[TS.tabLabel, { color }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
          {TAB_CONFIG[route.name]?.label ?? route.name}
        </Text>
      ),
      tabBarStyle,
      tabBarActiveTintColor: THEME.colors.info,
      tabBarInactiveTintColor: THEME.colors.textTertiary,
      tabBarHideOnKeyboard: true,
    })}
  >
    <Tab.Screen name="Dashboard" component={SuperAdminDashboardScreen} />
    <Tab.Screen name="Companies" component={CompaniesStackNavigator} />
    <Tab.Screen
      name="Applications"
      component={ApplicationsStackNavigator}
      options={{ tabBarBadge: badge(badges.applications) }}
    />
    <Tab.Screen name="Queues" component={LaunchQueuesScreen} options={{ tabBarBadge: badge(badges.held) }} />
    <Tab.Screen name="More" component={MoreStackNavigator} options={{ tabBarBadge: badge(badges.demos) }} />
  </Tab.Navigator>
  );
};

const TS = StyleSheet.create({
  tabBar: {
    backgroundColor: THEME.colors.neutral0,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.border,
    paddingTop: TAB_BAR_PADDING,
    elevation: 8,
    shadowColor: THEME.colors.neutral900,
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06,
    shadowRadius: 8
  },
  iconWrap: {
    width: 36,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8
  },
  iconWrapActive: {
    backgroundColor: THEME.colors.infoLight
  },
  // Overline's size and weight, in sentence case and without its tracking, so
  // "Applications" fits a fifth of a phone; on the line height of labelSm.
  tabLabel: {
    ...THEME.typography.overline,
    textTransform: 'none',
    letterSpacing: 0,
    lineHeight: THEME.typography.labelSm.lineHeight,
    marginTop: 1
  },
});

export default SuperAdminNavigator;
