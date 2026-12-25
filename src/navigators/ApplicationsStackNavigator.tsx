// ═══════════════════════════════════════════════════════
// FinMatrix — Applications stack (Super Admin)
// ═══════════════════════════════════════════════════════
// Applications for full access: the list, and one application with what the
// business told us. A stack inside the tab, like Companies, so navigating
// from elsewhere must name the screen:
//
//   navigate('Applications', { screen: 'ApplicationDetail', params: { id } })

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import ApplicationsScreen from '../screens/SuperAdmin/Applications/ApplicationsScreen';
import ApplicationDetailScreen from '../screens/SuperAdmin/Applications/ApplicationDetailScreen';

export type ApplicationsStackParamList = {
  ApplicationList: undefined;
  ApplicationDetail: { id: string; name?: string };
};

const Stack = createNativeStackNavigator<ApplicationsStackParamList>();

const ApplicationsStackNavigator: React.FC = () => (
  <Stack.Navigator id="ApplicationsStack" screenOptions={{ headerShown: false }}>
    <Stack.Screen name="ApplicationList" component={ApplicationsScreen} />
    <Stack.Screen name="ApplicationDetail" component={ApplicationDetailScreen} />
  </Stack.Navigator>
);

export default ApplicationsStackNavigator;
