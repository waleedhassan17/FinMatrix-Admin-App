// ═══════════════════════════════════════════════════════
// FinMatrix — More stack (Super Admin)
// ═══════════════════════════════════════════════════════
// A phone has room for five tabs. The four that hold daily work (Dashboard,
// Companies, Applications, Trials) keep theirs; everything else opens from
// this list, as in the customer app's More hub. Navigating here from
// elsewhere must name the screen:
//
//   navigate('More', { screen: 'DemoRequests' })

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import MoreScreen from '../screens/SuperAdmin/More/MoreScreen';
import UsersScreen from '../screens/SuperAdmin/Users/UsersScreen';
import DemoRequestsScreen from '../screens/SuperAdmin/Launch/DemoRequestsScreen';
import AdminSettingsScreen from '../screens/SuperAdmin/AdminSettings/AdminSettingsScreen';
import PaymentSubmissionsScreen from '../screens/SuperAdmin/PaymentSubmissions/PaymentSubmissionsScreen';
import RevenueAnalyticsScreen from '../screens/SuperAdmin/Analytics/RevenueAnalyticsScreen';
import SubscriptionPlansScreen from '../screens/SuperAdmin/SubscriptionPlans/SubscriptionPlansScreen';
import { BILLING_DISABLED_BUILD } from '../utils/featureFlags';

export type MoreStackParamList = {
  MoreHome: undefined;
  Users: undefined;
  DemoRequests: undefined;
  Settings: undefined;
  Payments: undefined;
  Analytics: undefined;
  Plans: undefined;
};

const Stack = createNativeStackNavigator<MoreStackParamList>();

const MoreStackNavigator: React.FC = () => (
  <Stack.Navigator id="MoreStack" screenOptions={{ headerShown: false }}>
    <Stack.Screen name="MoreHome" component={MoreScreen} />
    <Stack.Screen name="Users" component={UsersScreen} />
    <Stack.Screen name="DemoRequests" component={DemoRequestsScreen} />
    {/* BILLING-DISABLED BUILD: nothing is sold, so there are no payments to
        verify, no revenue to chart and no plans to edit. The screens are
        unregistered, not deleted — flipping the flag brings them back. */}
    {!BILLING_DISABLED_BUILD && (
      <>
        <Stack.Screen name="Payments" component={PaymentSubmissionsScreen} />
        <Stack.Screen name="Analytics" component={RevenueAnalyticsScreen} />
        <Stack.Screen name="Plans" component={SubscriptionPlansScreen} />
      </>
    )}
    <Stack.Screen name="Settings" component={AdminSettingsScreen} />
  </Stack.Navigator>
);

export default MoreStackNavigator;
