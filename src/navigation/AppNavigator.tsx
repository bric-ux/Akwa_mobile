import { fetchHasCohostAccess } from '../hooks/useCohosts';
import React from 'react';
import { Alert, Platform } from 'react-native';
import { NavigationContainer, useNavigationContainerRef, CommonActions, DefaultTheme } from '@react-navigation/native';
import { createStackNavigator, TransitionPresets } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SaveSheetProvider } from '../components/trips/SaveSheet';
import FeatureAnnouncementModal from '../components/FeatureAnnouncementModal';
import PhoneRequiredPrompt from '../components/PhoneRequiredPrompt';
import { useAuth } from '../services/AuthContext';
import { supabase } from '../services/supabase';
import { HOST_COLORS, VEHICLE_COLORS, TRAVELER_COLORS, MONTHLY_RENTAL_COLORS, HOTEL_COLORS } from '../constants/colors';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import { useLanguage } from '../contexts/LanguageContext';
import { PushNotificationBootstrap } from '../components/PushNotificationBootstrap';
import { PushNotificationNavigationHandler } from '../components/PushNotificationNavigationHandler';
import AuthSessionFade from '../components/AuthSessionFade';
import { appLinking } from './linking';

// Screens
import HomeScreen from '../screens/HomeScreen';
import AuthScreen from '../screens/AuthScreen';
import EmailVerificationScreen from '../screens/EmailVerificationScreen';
import SearchScreen from '../screens/SearchScreen';
import MessagingScreen from '../screens/MessagingScreen';
import PropertyDetailsScreen from '../screens/PropertyDetailsScreen';
import BookingScreen from '../screens/BookingScreen';
import MyBookingsScreen from '../screens/MyBookingsScreen';
import GroupPaymentScreen from '../screens/GroupPaymentScreen';
import PlanBuilderScreen from '../screens/PlanBuilderScreen';
import PlanShareScreen from '../screens/PlanShareScreen';
import TripsScreen from '../screens/TripsScreen';
import TripScreen from '../screens/TripScreen';
import PropertyBookingDetailsScreen from '../screens/PropertyBookingDetailsScreen';
import VehicleBookingDetailsScreen from '../screens/VehicleBookingDetailsScreen';
import ProfileScreen from '../screens/ProfileScreen';
import EditProfileScreen from '../screens/EditProfileScreen';
import HostProfileScreen from '../screens/HostProfileScreen';
import HostBookingsScreen from '../screens/HostBookingsScreen';
import SettingsScreen from '../screens/SettingsScreen';
import HelpAssistantScreen from '../screens/HelpAssistantScreen';
import ReviewPrompt from '../components/ReviewPrompt';
import ChristmasPopup from '../components/ChristmasPopup';
import NewYearPopup from '../components/NewYearPopup';
import { useSeasonalCampaign } from '../services/seasonalPopup';
import ZipGameScreen from '../screens/ZipGameScreen';
import ZipLeaderboardScreen from '../screens/ZipLeaderboardScreen';
import GameHubScreen from '../screens/GameHubScreen';
import MotAMotScreen from '../screens/MotAMotScreen';
import GameLeaderboardScreen from '../screens/GameLeaderboardScreen';
import MatchPredictionScreen from '../screens/MatchPredictionScreen';
import FavoritesScreen from '../screens/FavoritesScreen';
import SupabaseTestScreen from '../screens/SupabaseTestScreen';
import BecomeHostScreen from '../screens/BecomeHostScreen';
import AddListingChoiceScreen from '../screens/AddListingChoiceScreen';
import AddHotelEstablishmentScreen from '../screens/AddHotelEstablishmentScreen';
import ManageHotelRoomTypesScreen from '../screens/ManageHotelRoomTypesScreen';
import MyHotelEstablishmentsScreen from '../screens/MyHotelEstablishmentsScreen';
import HotelOwnerBookingsScreen from '../screens/HotelOwnerBookingsScreen';
import HotelOwnerPayoutsScreen from '../screens/HotelOwnerPayoutsScreen';
import MonthlyRentalApplyScreen from '../screens/MonthlyRentalApplyScreen';
import HostOnboardingAssistantScreen from '../screens/HostOnboardingAssistantScreen';
import MyHostApplicationsScreen from '../screens/MyHostApplicationsScreen';
import ApplicationDetailsScreen from '../screens/ApplicationDetailsScreen';
import MyPropertiesScreen from '../screens/MyPropertiesScreen';
import PropertyCalendarScreen from '../screens/PropertyCalendarScreen';
import AdminDashboardScreen from '../screens/AdminDashboardScreen';
import AdminApplicationsScreen from '../screens/AdminApplicationsScreen';
import AdminPropertiesScreen from '../screens/AdminPropertiesScreen';
import AdminStatsScreen from '../screens/AdminStatsScreen';
import AdminUsersScreen from '../screens/AdminUsersScreen';
import AdminProfileShareScreen from '../screens/AdminProfileShareScreen';
import AdminPushNotificationScreen from '../screens/AdminPushNotificationScreen';
import AdminCommissionNoticeScreen from '../screens/AdminCommissionNoticeScreen';
import AdminIdentityDocumentsScreen from '../screens/AdminIdentityDocumentsScreen';
import AdminNotificationsScreen from '../screens/AdminNotificationsScreen';
import PdfViewerScreen from '../screens/PdfViewerScreen';
import EditPropertyScreen from '../screens/EditPropertyScreen';
// import MessagingDebugScreen from '../screens/MessagingDebugScreen'; // Désactivé en production
import HostPaymentInfoScreen from '../screens/HostPaymentInfoScreen';
import AdminHostPaymentInfoScreen from '../screens/AdminHostPaymentInfoScreen';
import AdminReviewsScreen from '../screens/AdminReviewsScreen';
import AdminVehiclesScreen from '../screens/AdminVehiclesScreen';
import HostStatsScreen from '../screens/HostStatsScreen';
import HostPayoutsScreen from '../screens/HostPayoutsScreen';
import HostSubscriptionScreen from '../screens/HostSubscriptionScreen';
import MyMonthlyRentalListingsScreen from '../screens/MyMonthlyRentalListingsScreen';
import AddMonthlyRentalListingScreen from '../screens/AddMonthlyRentalListingScreen';
import EditMonthlyRentalListingScreen from '../screens/EditMonthlyRentalListingScreen';
import MonthlyRentalCandidaturesScreen from '../screens/MonthlyRentalCandidaturesScreen';
import MonthlyRentalOwnerCandidaturesScreen from '../screens/MonthlyRentalOwnerCandidaturesScreen';
import MonthlyRentalStatsScreen from '../screens/MonthlyRentalStatsScreen';
import MonthlyRentalListingDetailScreen from '../screens/MonthlyRentalListingDetailScreen';
import HotelEstablishmentDetailScreen from '../screens/HotelEstablishmentDetailScreen';
import HotelBookingDetailScreen from '../screens/HotelBookingDetailScreen';
import HostReferralScreen from '../screens/HostReferralScreen';
import PrivacyPolicyScreen from '../screens/PrivacyPolicyScreen';
import TermsScreen from '../screens/TermsScreen';
import PropertyManagementScreen from '../screens/PropertyManagementScreen';
import PropertyPricingScreen from '../screens/PropertyPricingScreen';
import PropertyRulesScreen from '../screens/PropertyRulesScreen';
import GuestReferralScreen from '../screens/GuestReferralScreen';
import ModeTransitionScreen from '../screens/ModeTransitionScreen';
import ConciergerieScreen from '../screens/ConciergerieScreen';
import VehiclesScreen from '../screens/VehiclesScreen';
import VehicleDetailsScreen from '../screens/VehicleDetailsScreen';
import AddVehicleScreen from '../screens/AddVehicleScreen';
import MyVehiclesScreen from '../screens/MyVehiclesScreen';
import HostVehicleBookingsScreen from '../screens/HostVehicleBookingsScreen';
import MyVehicleBookingsScreen from '../screens/MyVehicleBookingsScreen';
import VehicleBookingScreen from '../screens/VehicleBookingScreen';
import EditVehicleScreen from '../screens/EditVehicleScreen';
import VehicleManagementScreen from '../screens/VehicleManagementScreen';
import VehicleCalendarScreen from '../screens/VehicleCalendarScreen';
import VehiclePricingScreen from '../screens/VehiclePricingScreen';
import VehicleReviewsScreen from '../screens/VehicleReviewsScreen';
import VehicleOwnerStatsScreen from '../screens/VehicleOwnerStatsScreen';
import VehicleOwnerPayoutsScreen from '../screens/VehicleOwnerPayoutsScreen';
import PenaltiesScreen from '../screens/PenaltiesScreen';
import AdminPenaltiesScreen from '../screens/AdminPenaltiesScreen';
import DeclareDisputeScreen from '../screens/DeclareDisputeScreen';
import AdminRefundsScreen from '../screens/AdminRefundsScreen';
import AdminSupportInboxScreen from '../screens/AdminSupportInboxScreen';
import AdminSupportThreadScreen from '../screens/AdminSupportThreadScreen';
import AdminBookingManagementScreen from '../screens/AdminBookingManagementScreen';
import AdminBookingStatusListScreen from '../screens/AdminBookingStatusListScreen';
import AdminRevenueScreen from '../screens/AdminRevenueScreen';
import AdminPayoutsScreen from '../screens/AdminPayoutsScreen';
import AdminReferralPayoutsScreen from '../screens/AdminReferralPayoutsScreen';
import AdminBookingCalculationTestScreen from '../screens/AdminBookingCalculationTestScreen';
import AdminCommissionPaymentTestScreen from '../screens/AdminCommissionPaymentTestScreen';
import AdminWaveTestScreen from '../screens/AdminWaveTestScreen';
import AdminMonthlyRentalScreen from '../screens/AdminMonthlyRentalScreen';
import AdminHotelsScreen from '../screens/AdminHotelsScreen';
import AdminMediaLibraryScreen from '../screens/AdminMediaLibraryScreen';
import AdminFeatureFlagsScreen from '../screens/AdminFeatureFlagsScreen';
import AdminConversationsScreen from '../screens/AdminConversationsScreen';
import AdminArrivalsScreen from '../screens/AdminArrivalsScreen';
import ArrivalCheckScreen from '../screens/ArrivalCheckScreen';
import AdminReportsScreen from '../screens/AdminReportsScreen';
import AdminPromoCampaignsScreen from '../screens/AdminPromoCampaignsScreen';
import HostReviewsScreen from '../screens/HostReviewsScreen';
import MyGuestReviewsScreen from '../screens/MyGuestReviewsScreen';
import MyVehicleRenterReviewsScreen from '../screens/MyVehicleRenterReviewsScreen';
import PropertyReviewsScreen from '../screens/PropertyReviewsScreen';
import StripeReturnHandler from '../components/StripeReturnHandler';
import WaveReturnHandler from '../components/WaveReturnHandler';
import { AdminNotificationsProvider } from '../contexts/AdminNotificationsContext';
import { ToastProvider } from '../contexts/ToastContext';
import MyMonthlyRentalCandidaturesScreen from '../screens/MyMonthlyRentalCandidaturesScreen';
import {
  TabNotificationBadgesProvider,
  useTabNotificationBadges,
} from '../contexts/TabNotificationBadgesContext';
import { TabBarBadgeIcon } from '../components/TabBarBadgeIcon';
import { TabBarAvatarIcon } from '../components/TabBarAvatarIcon';
import { FLOATING_TAB_BAR_OPTIONS } from './floatingTabBar';
import { tabLabel } from './tabLabel';
import { TAB_SCREEN_LISTENERS } from './tabBarScroll';

// Types
import { RootStackParamList, TabParamList, HostTabParamList, VehicleTabParamList, VehicleOwnerTabParamList, MonthlyRentalTabParamList, HotelOwnerTabParamList } from '../types';

const Stack = createStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();
const HostTab = createBottomTabNavigator<HostTabParamList>();
const VehicleTab = createBottomTabNavigator<VehicleTabParamList>();
const VehicleOwnerTab = createBottomTabNavigator<VehicleOwnerTabParamList>();
const MonthlyRentalTab = createBottomTabNavigator<MonthlyRentalTabParamList>();
const HotelOwnerTab = createBottomTabNavigator<HotelOwnerTabParamList>();

// Fond blanc comme l'écran de démarrage : le thème par défaut (#F2F2F2) donnait un écran gris au lancement.
const NAV_THEME = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: '#ffffff' } };

// Tab Navigator
const TabNavigator = () => {
  const badges = useTabNotificationBadges();
  const { t } = useLanguage();

  return (
    <Tab.Navigator
      screenListeners={TAB_SCREEN_LISTENERS}
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          if (route.name.endsWith('ProfileTab')) {
            return <TabBarAvatarIcon focused={focused} color={color} size={size} />;
          }
          let iconName: keyof typeof Ionicons.glyphMap;
          let badgeCount = 0;

          if (route.name === 'HomeTab') {
            iconName = focused ? 'search' : 'search-outline';
          } else if (route.name === 'MessagingTab') {
            iconName = focused ? 'chatbubbles' : 'chatbubbles-outline';
            badgeCount = badges.unreadMessages;
          } else if (route.name === 'BookingsTab') {
            iconName = focused ? 'calendar' : 'calendar-outline';
            badgeCount = badges.guestBookingsTotal;
          } else if (route.name === 'FavoritesTab') {
            iconName = focused ? 'heart' : 'heart-outline';
          } else if (route.name === 'ProfileTab') {
            iconName = focused ? 'person' : 'person-outline';
          } else {
            iconName = 'search-outline';
          }

          return (
            <TabBarBadgeIcon
              name={iconName}
              focused={focused}
              color={color}
              size={size}
              badgeCount={badgeCount}
            />
          );
        },
        ...FLOATING_TAB_BAR_OPTIONS,
        tabBarActiveTintColor: '#e67e22',
        tabBarInactiveTintColor: 'gray',
        headerShown: false,
      })}
    >
      <Tab.Screen 
        name="HomeTab" 
        component={HomeScreen}
        options={{ tabBarLabel: tabLabel(t('nav.explore')) }}
      />
      <Tab.Screen 
        name="MessagingTab" 
        component={MessagingScreen}
        options={{ tabBarLabel: tabLabel(t('nav.messages')) }}
      />
      <Tab.Screen
        name="BookingsTab"
        component={MyBookingsScreen}
        options={{ tabBarLabel: tabLabel(t('tab.trips')) }}
      />
      <Tab.Screen 
        name="FavoritesTab" 
        component={FavoritesScreen}
        options={{ tabBarLabel: tabLabel(t('nav.favorites')) }}
      />
      <Tab.Screen 
        name="ProfileTab" 
        component={ProfileScreen}
        options={{ tabBarLabel: tabLabel(t('tab.profile')) }}
      />
    </Tab.Navigator>
  );
};

// Host Tab Navigator (pour les hôtes)
const HostTabNavigator = () => {
  const badges = useTabNotificationBadges();
  const { t } = useLanguage();

  return (
    <HostTab.Navigator
      screenListeners={TAB_SCREEN_LISTENERS}
      initialRouteName="HostPropertiesTab"
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          if (route.name.endsWith('ProfileTab')) {
            return <TabBarAvatarIcon focused={focused} color={color} size={size} />;
          }
          let iconName: keyof typeof Ionicons.glyphMap;
          let badgeCount = 0;

          if (route.name === 'HostPropertiesTab') {
            iconName = focused ? 'home' : 'home-outline';
            badgeCount = badges.hostPropertyBookings;
          } else if (route.name === 'HostBookingsTab') {
            iconName = focused ? 'calendar' : 'calendar-outline';
            badgeCount = badges.hostPropertyBookings;
          } else if (route.name === 'HostMessagingTab') {
            iconName = focused ? 'chatbubbles' : 'chatbubbles-outline';
            badgeCount = badges.unreadMessages;
          } else if (route.name === 'HostStatsTab') {
            iconName = focused ? 'stats-chart' : 'stats-chart-outline';
          } else if (route.name === 'HostPayoutsTab') {
            iconName = focused ? 'wallet' : 'wallet-outline';
          } else if (route.name === 'HostProfileTab') {
            iconName = focused ? 'person' : 'person-outline';
          } else {
            iconName = 'home-outline';
          }

          return (
            <TabBarBadgeIcon
              name={iconName}
              focused={focused}
              color={color}
              size={size}
              badgeCount={badgeCount}
            />
          );
        },
        ...FLOATING_TAB_BAR_OPTIONS,
        tabBarActiveTintColor: HOST_COLORS.primary,
        tabBarInactiveTintColor: 'gray',
        headerShown: false,
      })}
    >
      <HostTab.Screen 
        name="HostPropertiesTab" 
        component={MyPropertiesScreen}
        options={{ tabBarLabel: tabLabel(t('tab.hostListings')) }}
      />
      <HostTab.Screen
        name="HostBookingsTab"
        component={HostBookingsScreen}
        options={{ tabBarLabel: tabLabel(t('tab.calendar')) }}
      />
      <HostTab.Screen 
        name="HostMessagingTab" 
        component={MessagingScreen}
        options={{ tabBarLabel: tabLabel(t('nav.messages')) }}
      />
      <HostTab.Screen 
        name="HostStatsTab" 
        component={HostStatsScreen}
        options={{ tabBarLabel: tabLabel(t('tab.stats')) }}
      />
      <HostTab.Screen 
        name="HostPayoutsTab" 
        component={HostPayoutsScreen}
        options={{ tabBarLabel: tabLabel(t('tab.earnings')) }}
      />
      <HostTab.Screen 
        name="HostProfileTab" 
        component={ProfileScreen}
        options={{ tabBarLabel: tabLabel(t('tab.profile')) }}
      />
    </HostTab.Navigator>
  );
};

// Vehicle Owner Tab Navigator (pour les propriétaires de véhicules)
const VehicleOwnerTabNavigator = () => {
  const badges = useTabNotificationBadges();
  const { t } = useLanguage();

  return (
    <VehicleOwnerTab.Navigator
      screenListeners={TAB_SCREEN_LISTENERS}
      initialRouteName="VehicleOwnerVehiclesTab"
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          if (route.name.endsWith('ProfileTab')) {
            return <TabBarAvatarIcon focused={focused} color={color} size={size} />;
          }
          let iconName: keyof typeof Ionicons.glyphMap;
          let badgeCount = 0;

          if (route.name === 'VehicleOwnerVehiclesTab') {
            iconName = focused ? 'car' : 'car-outline';
            badgeCount = badges.hostVehicleBookings;
          } else if (route.name === 'VehicleOwnerBookingsTab') {
            iconName = focused ? 'calendar' : 'calendar-outline';
            badgeCount = badges.hostVehicleBookings;
          } else if (route.name === 'VehicleOwnerMessagingTab') {
            iconName = focused ? 'chatbubbles' : 'chatbubbles-outline';
            badgeCount = badges.unreadMessages;
          } else if (route.name === 'VehicleOwnerStatsTab') {
            iconName = focused ? 'stats-chart' : 'stats-chart-outline';
          } else if (route.name === 'VehicleOwnerPayoutsTab') {
            iconName = focused ? 'wallet' : 'wallet-outline';
          } else if (route.name === 'VehicleOwnerProfileTab') {
            iconName = focused ? 'person' : 'person-outline';
          } else {
            iconName = 'car-outline';
          }

          return (
            <TabBarBadgeIcon
              name={iconName}
              focused={focused}
              color={color}
              size={size}
              badgeCount={badgeCount}
            />
          );
        },
        ...FLOATING_TAB_BAR_OPTIONS,
        tabBarActiveTintColor: VEHICLE_COLORS.primary,
        tabBarInactiveTintColor: 'gray',
        headerShown: false,
      })}
    >
      <VehicleOwnerTab.Screen 
        name="VehicleOwnerVehiclesTab" 
        component={MyVehiclesScreen}
        options={{ tabBarLabel: tabLabel(t('nav.vehicles')) }}
      />
      <VehicleOwnerTab.Screen
        name="VehicleOwnerBookingsTab"
        component={HostVehicleBookingsScreen}
        options={{ tabBarLabel: tabLabel(t('tab.calendar')) }}
      />
      <VehicleOwnerTab.Screen 
        name="VehicleOwnerMessagingTab" 
        component={MessagingScreen}
        options={{ tabBarLabel: tabLabel(t('nav.messages')) }}
      />
      <VehicleOwnerTab.Screen 
        name="VehicleOwnerStatsTab" 
        component={VehicleOwnerStatsScreen}
        options={{ tabBarLabel: tabLabel(t('tab.stats')) }}
      />
      <VehicleOwnerTab.Screen 
        name="VehicleOwnerPayoutsTab" 
        component={VehicleOwnerPayoutsScreen}
        options={{ tabBarLabel: tabLabel(t('tab.earnings')) }}
      />
      <VehicleOwnerTab.Screen 
        name="VehicleOwnerProfileTab" 
        component={ProfileScreen}
        options={{ tabBarLabel: tabLabel(t('tab.profile')) }}
      />
    </VehicleOwnerTab.Navigator>
  );
};

// Vehicle Tab Navigator (pour la recherche de véhicules par les voyageurs)
const VehicleTabNavigator = () => {
  const badges = useTabNotificationBadges();
  const { t } = useLanguage();

  return (
    <VehicleTab.Navigator
      screenListeners={TAB_SCREEN_LISTENERS}
      initialRouteName="VehiclesTab"
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          if (route.name.endsWith('ProfileTab')) {
            return <TabBarAvatarIcon focused={focused} color={color} size={size} />;
          }
          let iconName: keyof typeof Ionicons.glyphMap;
          let badgeCount = 0;

          if (route.name === 'VehiclesTab') {
            iconName = focused ? 'car' : 'car-outline';
          } else if (route.name === 'VehicleBookingsTab') {
            iconName = focused ? 'calendar' : 'calendar-outline';
            badgeCount = badges.guestVehicleBookings;
          } else if (route.name === 'VehicleMessagingTab') {
            iconName = focused ? 'chatbubbles' : 'chatbubbles-outline';
            badgeCount = badges.unreadMessages;
          } else if (route.name === 'VehicleFavoritesTab') {
            iconName = focused ? 'heart' : 'heart-outline';
          } else if (route.name === 'VehicleProfileTab') {
            iconName = focused ? 'person' : 'person-outline';
          } else {
            iconName = 'car-outline';
          }

          return (
            <TabBarBadgeIcon
              name={iconName}
              focused={focused}
              color={color}
              size={size}
              badgeCount={badgeCount}
            />
          );
        },
        ...FLOATING_TAB_BAR_OPTIONS,
        tabBarActiveTintColor: TRAVELER_COLORS.primary,
        tabBarInactiveTintColor: 'gray',
        headerShown: false,
      })}
    >
      <VehicleTab.Screen 
        name="VehiclesTab" 
        component={VehiclesScreen}
        options={{ tabBarLabel: tabLabel(t('nav.search')) }}
      />
      <VehicleTab.Screen 
        name="VehicleBookingsTab" 
        component={MyVehicleBookingsScreen}
        options={{ tabBarLabel: tabLabel(t('tab.calendar')) }}
      />
      <VehicleTab.Screen 
        name="VehicleMessagingTab" 
        component={MessagingScreen}
        options={{ tabBarLabel: tabLabel(t('nav.messages')) }}
      />
      <VehicleTab.Screen 
        name="VehicleFavoritesTab" 
        component={FavoritesScreen}
        options={{ tabBarLabel: tabLabel(t('nav.favorites')) }}
      />
      <VehicleTab.Screen 
        name="VehicleProfileTab" 
        component={ProfileScreen}
        options={{ tabBarLabel: tabLabel(t('tab.profile')) }}
      />
    </VehicleTab.Navigator>
  );
};

// Mode bail longue durée (propriétaire : logements, candidatures, messages, stats, compte)
const MonthlyRentalOwnerTabNavigator = () => {
  const badges = useTabNotificationBadges();
  const { t } = useLanguage();

  return (
    <MonthlyRentalTab.Navigator
      screenListeners={TAB_SCREEN_LISTENERS}
      initialRouteName="MonthlyRentalListingsTab"
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          if (route.name.endsWith('ProfileTab')) {
            return <TabBarAvatarIcon focused={focused} color={color} size={size} />;
          }
          let iconName: keyof typeof Ionicons.glyphMap;
          let badgeCount = 0;
          if (route.name === 'MonthlyRentalListingsTab') {
            iconName = focused ? 'home' : 'home-outline';
          } else if (route.name === 'MonthlyRentalCandidaturesTab') {
            iconName = focused ? 'people' : 'people-outline';
          } else if (route.name === 'MonthlyRentalMessagesTab') {
            iconName = focused ? 'chatbubbles' : 'chatbubbles-outline';
            badgeCount = badges.unreadMessages;
          } else if (route.name === 'MonthlyRentalStatsTab') {
            iconName = focused ? 'stats-chart' : 'stats-chart-outline';
          } else if (route.name === 'MonthlyRentalProfileTab') {
            iconName = focused ? 'person' : 'person-outline';
          } else {
            iconName = 'home-outline';
          }
          return (
            <TabBarBadgeIcon
              name={iconName}
              focused={focused}
              color={color}
              size={size}
              badgeCount={badgeCount}
            />
          );
        },
        ...FLOATING_TAB_BAR_OPTIONS,
        tabBarActiveTintColor: MONTHLY_RENTAL_COLORS.primary,
        tabBarInactiveTintColor: 'gray',
        headerShown: false,
      })}
    >
      <MonthlyRentalTab.Screen
        name="MonthlyRentalListingsTab"
        component={MyMonthlyRentalListingsScreen}
        options={{ tabBarLabel: tabLabel(t('tab.listings')) }}
      />
      <MonthlyRentalTab.Screen
        name="MonthlyRentalCandidaturesTab"
        component={MonthlyRentalOwnerCandidaturesScreen}
        options={{ tabBarLabel: tabLabel(t('tab.requests')) }}
      />
      <MonthlyRentalTab.Screen
        name="MonthlyRentalMessagesTab"
        component={MessagingScreen}
        options={{ tabBarLabel: tabLabel(t('nav.messages')) }}
      />
      <MonthlyRentalTab.Screen
        name="MonthlyRentalStatsTab"
        component={MonthlyRentalStatsScreen}
        options={{ tabBarLabel: tabLabel(t('tab.stats')) }}
      />
      <MonthlyRentalTab.Screen
        name="MonthlyRentalProfileTab"
        component={ProfileScreen}
        options={{ tabBarLabel: tabLabel(t('tab.profile')) }}
      />
    </MonthlyRentalTab.Navigator>
  );
};

// Mode Hôtel (établissements, réservations, messages, compte)
const HotelOwnerTabNavigator = () => {
  const badges = useTabNotificationBadges();
  const { t } = useLanguage();

  return (
    <HotelOwnerTab.Navigator
      screenListeners={TAB_SCREEN_LISTENERS}
      initialRouteName="HotelEstablishmentsTab"
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          if (route.name.endsWith('ProfileTab')) {
            return <TabBarAvatarIcon focused={focused} color={color} size={size} />;
          }
          let iconName: keyof typeof Ionicons.glyphMap;
          let badgeCount = 0;
          if (route.name === 'HotelEstablishmentsTab') {
            iconName = focused ? 'business' : 'business-outline';
          } else if (route.name === 'HotelBookingsTab') {
            iconName = focused ? 'calendar' : 'calendar-outline';
          } else if (route.name === 'HotelMessagesTab') {
            iconName = focused ? 'chatbubbles' : 'chatbubbles-outline';
            badgeCount = badges.unreadMessages;
          } else if (route.name === 'HotelProfileTab') {
            iconName = focused ? 'person' : 'person-outline';
          } else {
            iconName = 'business-outline';
          }
          return (
            <TabBarBadgeIcon
              name={iconName}
              focused={focused}
              color={color}
              size={size}
              badgeCount={badgeCount}
            />
          );
        },
        ...FLOATING_TAB_BAR_OPTIONS,
        tabBarActiveTintColor: HOTEL_COLORS.primary,
        tabBarInactiveTintColor: 'gray',
        headerShown: false,
      })}
    >
      <HotelOwnerTab.Screen
        name="HotelEstablishmentsTab"
        component={MyHotelEstablishmentsScreen}
        options={{ tabBarLabel: tabLabel(t('tab.hotels')) }}
      />
      <HotelOwnerTab.Screen
        name="HotelBookingsTab"
        component={HotelOwnerBookingsScreen}
        options={{ tabBarLabel: tabLabel(t('tab.calendar')) }}
      />
      <HotelOwnerTab.Screen
        name="HotelPayoutsTab"
        component={HotelOwnerPayoutsScreen}
        options={{ tabBarLabel: tabLabel(t('tab.earnings')) }}
      />
      <HotelOwnerTab.Screen
        name="HotelMessagesTab"
        component={MessagingScreen}
        options={{ tabBarLabel: tabLabel(t('nav.messages')) }}
      />
      <HotelOwnerTab.Screen
        name="HotelProfileTab"
        component={ProfileScreen}
        options={{ tabBarLabel: tabLabel(t('tab.profile')) }}
      />
    </HotelOwnerTab.Navigator>
  );
};

/** Écrans que l'on peut ouvrir depuis un lien (voir linking.ts). */
const LINKED_SCREENS = new Set<string>([
  'PropertyDetails',
  'VehicleDetails',
  'HostProfile',
  'PlanShare',
  'GroupPayment',
  'HostBookings',
  'HostVehicleBookings',
]);

// Main Stack Navigator
const AppNavigator = () => {
  const navigationRef = useNavigationContainerRef<RootStackParamList>();
  const { user, loading: authLoading, updateRequired } = useAuth();
  const seasonalCampaign = useSeasonalCampaign();
  const { monthlyRental, hotel: hotelEnabled } = useFeatureFlags();
  const hasCheckedMode = React.useRef(false);

  React.useEffect(() => {
    if (!user) {
      hasCheckedMode.current = false;
    }
  }, [user]);

  /** Ouvre l'espace préféré ; un écran ouvert par un lien reste affiché, l'espace est placé dessous. */
  const enterSpace = (space: keyof RootStackParamList) => {
    const root = navigationRef.getRootState();
    const top = root?.routes[root.index ?? root.routes.length - 1];
    const keepTop = !!top && LINKED_SCREENS.has(top.name);
    navigationRef.dispatch(
      CommonActions.reset({
        index: keepTop ? 1 : 0,
        routes: keepTop ? [{ name: space }, top] : [{ name: space }],
      } as Parameters<typeof CommonActions.reset>[0])
    );
  };

  React.useEffect(() => {
    const checkAndNavigate = async () => {
      if (!authLoading && user && !hasCheckedMode.current) {
        // Attendre que le navigator soit prêt
        const checkReady = setInterval(() => {
          if (navigationRef.isReady()) {
            clearInterval(checkReady);
            // Connexion depuis Auth : AuthScreen gère la navigation (évite double reset + lag)
            const activeRoute = navigationRef.getCurrentRoute()?.name;
            if (activeRoute === 'Auth') {
              hasCheckedMode.current = true;
              return;
            }
            hasCheckedMode.current = true;
            (async () => {
              try {
                const preferredMode = await AsyncStorage.getItem('preferredMode');
                
                // Vérifier que l'utilisateur est bien hôte avant d'appliquer le mode hôte
                if (preferredMode === 'host') {
                  // Vérifier le statut hôte dans le profil
                  const { data: profile, error: profileError } = await supabase
                    .from('profiles')
                    .select('is_host')
                    .eq('user_id', user.id)
                    .single();

                  if (profileError) {
                    console.error('Error checking host status:', profileError);
                    // En cas d'erreur, ne pas appliquer le mode hôte
                    await AsyncStorage.setItem('preferredMode', 'traveler');
                    return;
                  }

                  // Vérifier aussi si l'utilisateur a des propriétés (au cas où is_host serait false mais qu'il ait des propriétés)
                  const { data: properties } = await supabase
                    .from('properties')
                    .select('id')
                    .eq('host_id', user.id)
                    .limit(1);

                  const isHost =
                    profile?.is_host || (properties && properties.length > 0) || (await fetchHasCohostAccess());

                  if (isHost) {
                    enterSpace('HostSpace');
                  } else {
                    // L'utilisateur n'est pas hôte, réinitialiser le mode préféré
                    await AsyncStorage.setItem('preferredMode', 'traveler');
                  }
                } else if (preferredMode === 'vehicle') {
                  // Vérifier si l'utilisateur a des véhicules
                  const { data: vehicles } = await supabase
                    .from('vehicles')
                    .select('id')
                    .eq('owner_id', user.id)
                    .limit(1);

                  if (vehicles && vehicles.length > 0) {
                    enterSpace('VehicleOwnerSpace');
                  } else {
                    // L'utilisateur n'a pas de véhicules, réinitialiser le mode préféré
                    await AsyncStorage.setItem('preferredMode', 'traveler');
                  }
                } else if (monthlyRental && preferredMode === 'monthly_rental') {
                  const { data: listings } = await supabase
                    .from('monthly_rental_listings')
                    .select('id')
                    .eq('owner_id', user.id)
                    .limit(1);
                  if (listings && listings.length > 0) {
                    enterSpace('MonthlyRentalOwnerSpace');
                  } else {
                    await AsyncStorage.setItem('preferredMode', 'traveler');
                  }
                } else if (hotelEnabled && preferredMode === 'hotel') {
                  const { data: hotels } = await supabase
                    .from('hotel_establishments')
                    .select('id')
                    .eq('host_id', user.id)
                    .limit(1);
                  if (hotels && hotels.length > 0) {
                    enterSpace('HotelOwnerSpace');
                  } else {
                    await AsyncStorage.setItem('preferredMode', 'traveler');
                  }
                }
              } catch (error) {
                console.error('Error checking preferred mode:', error);
                // En cas d'erreur, réinitialiser le mode préféré
                await AsyncStorage.setItem('preferredMode', 'traveler');
              }
            })();
          }
        }, 100);

        // Nettoyer après 5 secondes max
        setTimeout(() => clearInterval(checkReady), 5000);
      }
    };

    checkAndNavigate();
  }, [user, authLoading, navigationRef, monthlyRental, hotelEnabled]);

  return (
    <NavigationContainer ref={navigationRef} linking={appLinking} theme={NAV_THEME}>
      <PushNotificationBootstrap />
      <PushNotificationNavigationHandler navigationRef={navigationRef} />
      <TabNotificationBadgesProvider>
      <ToastProvider>
      <AdminNotificationsProvider>
      <AuthSessionFade>
      <SaveSheetProvider navigate={(screen, params) => (navigationRef as any).navigate(screen, params)}>
      <Stack.Navigator
        initialRouteName="Home"
        screenOptions={{
          headerShown: false, // Pas de header par défaut
          gestureEnabled: true,
          // Transitions cohérentes pour tous les écrans
          presentation: 'card',
          animationTypeForReplace: 'push',
        }}
      >
        <Stack.Screen 
          name="Home" 
          component={TabNavigator}
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen 
          name="HostSpace" 
          component={HostTabNavigator}
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen 
          name="VehicleOwnerSpace" 
          component={VehicleOwnerTabNavigator}
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen 
          name="VehicleSpace" 
          component={VehicleTabNavigator}
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen 
          name="MonthlyRentalOwnerSpace" 
          component={MonthlyRentalOwnerTabNavigator}
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="HotelOwnerSpace"
          component={HotelOwnerTabNavigator}
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen 
          name="Auth" 
          component={AuthScreen}
          options={{ 
            title: 'Authentification',
            headerShown: false,
            gestureEnabled: true,
            cardOverlayEnabled: true,
            ...(Platform.OS === 'android'
              ? TransitionPresets.FadeFromBottomAndroid
              : TransitionPresets.ModalSlideFromBottomIOS),
          }}
        />
        <Stack.Screen 
          name="EmailVerification" 
          component={EmailVerificationScreen}
          options={{ 
            title: 'Vérification d\'email',
            headerShown: false 
          }}
        />
        <Stack.Screen 
          name="Search" 
          component={SearchScreen}
          options={{ 
            title: 'Rechercher',
            headerShown: false 
          }}
        />
        <Stack.Screen 
          name="PropertyDetails" 
          component={PropertyDetailsScreen}
          options={{ 
            title: 'Détails de la propriété',
            headerBackTitle: 'Retour',
            // Garder l'écran d'en dessous affiché : le glissement retour vers l'accueil
            // ne le reconstruit pas au début du geste (fini la saccade).
            detachPreviousScreen: false,
          }}
        />
        <Stack.Screen
          name="MonthlyRentalListingDetail"
          component={MonthlyRentalListingDetailScreen}
          options={{ title: 'Bail longue durée', headerShown: false }}
        />
        <Stack.Screen
          name="HotelEstablishmentDetail"
          component={HotelEstablishmentDetailScreen}
          options={{ title: 'Hôtel', headerShown: false }}
        />
        <Stack.Screen
          name="HotelBookingDetail"
          component={HotelBookingDetailScreen}
          options={{ title: 'Réservation hôtel', headerShown: false }}
        />
        <Stack.Screen 
          name="Booking" 
          component={BookingScreen}
          options={{ 
            title: 'Réservation',
            headerBackTitle: 'Retour'
          }}
        />
        <Stack.Screen 
          name="HostProfile" 
          component={HostProfileScreen}
          options={{ 
            title: 'Profil de l\'hôte',
            headerShown: false 
          }}
        />
        <Stack.Screen 
          name="HostBookings" 
          component={HostBookingsScreen}
          options={{ 
            title: 'Gestion des réservations',
            headerShown: false 
          }}
        />
        <Stack.Screen 
          name="HostReviews" 
          component={HostReviewsScreen}
          options={{ 
            title: 'Avis reçus',
            headerShown: false 
          }}
        />
        <Stack.Screen 
          name="Settings" 
          component={SettingsScreen}
          options={{ 
            title: 'Paramètres',
            headerShown: false 
          }}
        />
        <Stack.Screen
          name="HelpAssistant"
          component={HelpAssistantScreen}
          options={{
            title: 'Aide',
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="ZipGame"
          component={ZipGameScreen}
          options={{
            title: 'Zip du jour',
            headerShown: false,
            gestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="ZipLeaderboard"
          component={ZipLeaderboardScreen}
          options={{
            title: 'Classement Zip',
            headerShown: false,
          }}
        />
        <Stack.Screen name="GameHub" component={GameHubScreen} options={{ title: 'AkwaHome Game', headerShown: false }} />
        <Stack.Screen
          name="MotAMot"
          component={MotAMotScreen}
          options={{ title: 'Mot à Mot', headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="GameLeaderboard"
          component={GameLeaderboardScreen}
          options={{ title: 'Classement', headerShown: false }}
        />
        <Stack.Screen
          name="MatchPrediction"
          component={MatchPredictionScreen}
          options={{
            title: 'Concours pronostic',
            headerShown: false,
          }}
        />
        <Stack.Screen 
          name="EditProfile" 
          component={EditProfileScreen}
          options={{ 
            title: 'Modifier le profil',
            headerShown: false 
          }}
        />
            <Stack.Screen 
              name="BecomeHost" 
              component={BecomeHostScreen}
              options={{ 
                title: 'Devenir hôte',
                headerShown: false 
              }}
            />
            <Stack.Screen
              name="AddListingChoice"
              component={AddListingChoiceScreen}
              options={{
                title: 'Ajouter un bien',
                headerShown: false,
              }}
            />
            <Stack.Screen
              name="AddHotelEstablishment"
              component={AddHotelEstablishmentScreen}
              options={{
                title: 'Nouvel établissement',
                headerShown: false,
              }}
            />
            <Stack.Screen
              name="ManageHotelRoomTypes"
              component={ManageHotelRoomTypesScreen}
              options={{
                title: 'Types de chambres',
                headerShown: false,
              }}
            />
            <Stack.Screen
              name="MonthlyRentalApply"
              component={MonthlyRentalApplyScreen}
              options={{
                title: 'Postuler',
                headerShown: false,
              }}
            />
            <Stack.Screen
              name="MyMonthlyRentalCandidatures"
              component={MyMonthlyRentalCandidaturesScreen}
              options={{
                title: 'Mes candidatures',
                headerShown: false,
              }}
            />
            <Stack.Screen
              name="HostOnboardingAssistant"
              component={HostOnboardingAssistantScreen}
              options={{
                title: 'Assistant annonce',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="MyHostApplications" 
              component={MyHostApplicationsScreen}
              options={{ 
                title: 'Mes candidatures',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="ApplicationDetails" 
              component={ApplicationDetailsScreen}
              options={{ 
                title: 'Détails de la candidature',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="HostReferral" 
              component={HostReferralScreen}
              options={{ 
                title: 'Système de Parrainage',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="GuestReferral" 
              component={GuestReferralScreen}
              options={{ 
                title: 'Système de Parrainage',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="HostPaymentInfo" 
              component={HostPaymentInfoScreen}
              options={{ 
                title: 'Informations de paiement',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="HostStats" 
              component={HostStatsScreen}
              options={{ 
                title: 'Statistiques détaillées',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="HostSubscription" 
              component={HostSubscriptionScreen}
              options={{ 
                title: 'Abonnement location mensuelle',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="MyMonthlyRentalListings" 
              component={MyMonthlyRentalListingsScreen}
              options={{ title: 'Mes bails longue durée', headerShown: false }}
            />
            <Stack.Screen 
              name="AddMonthlyRentalListing" 
              component={AddMonthlyRentalListingScreen}
              options={{ title: 'Ajouter un logement', headerShown: false }}
            />
            <Stack.Screen 
              name="EditMonthlyRentalListing" 
              component={EditMonthlyRentalListingScreen}
              options={{ title: 'Modifier le logement', headerShown: false }}
            />
            <Stack.Screen 
              name="MonthlyRentalCandidatures" 
              component={MonthlyRentalCandidaturesScreen}
              options={{ title: 'Candidatures', headerShown: false }}
            />
            <Stack.Screen 
              name="MyProperties" 
              component={MyPropertiesScreen}
              options={{ 
                title: 'Gestion des propriétés',
                headerShown: false 
              }}
            />
        <Stack.Screen 
          name="MyBookings" 
          component={MyBookingsScreen}
          options={{ 
            title: 'Mes réservations',
            headerShown: false 
          }}
        />
        <Stack.Screen
          name="GroupPayment"
          component={GroupPaymentScreen}
          options={{ title: 'Cagnotte', headerShown: false }}
        />
        <Stack.Screen name="PlanBuilder" component={PlanBuilderScreen} options={{ title: 'Monte ton Plan', headerShown: false }} />
        <Stack.Screen name="PlanShare" component={PlanShareScreen} options={{ title: 'Plan', headerShown: false }} />
        <Stack.Screen name="Trips" component={TripsScreen} options={{ title: 'Voyages de groupe', headerShown: false }} />
        <Stack.Screen name="Trip" component={TripScreen} options={{ title: 'Voyage', headerShown: false }} />
        <Stack.Screen 
          name="MyGuestReviews" 
          component={MyGuestReviewsScreen}
          options={{ 
            title: 'Mes avis',
            headerShown: false 
          }}
        />
        <Stack.Screen 
          name="MyVehicleRenterReviews" 
          component={MyVehicleRenterReviewsScreen}
          options={{ 
            title: 'Avis reçus',
            headerShown: false 
          }}
        />
        <Stack.Screen
          name="ArrivalCheck"
          component={ArrivalCheckScreen}
          options={{ title: 'Arrivée', headerShown: false }}
        />
        <Stack.Screen
          name="PropertyBookingDetails"
          component={PropertyBookingDetailsScreen}
          options={{ 
            title: 'Détails de réservation',
            headerShown: false 
          }}
        />
        <Stack.Screen
          name="VehicleBookingDetails"
          component={VehicleBookingDetailsScreen}
          options={{ 
            title: 'Détails de réservation',
            headerShown: false 
          }}
        />
        <Stack.Screen 
          name="Messaging" 
          component={MessagingScreen}
          options={{ 
            title: 'Messages',
            headerShown: false, // Pas de header vert
            headerBackTitle: 'Retour'
          }}
        />
        <Stack.Screen 
          name="Favorites" 
          component={FavoritesScreen}
          options={{ 
            title: 'Favoris',
            headerBackTitle: 'Retour',
            headerShown: false
          }}
        />
        <Stack.Screen 
          name="Profile" 
          component={ProfileScreen}
          options={{ 
            title: 'Mon compte',
            headerBackTitle: 'Retour',
            headerShown: false
          }}
        />
            <Stack.Screen 
              name="Admin" 
              component={AdminDashboardScreen}
              options={{ 
                title: 'Administration',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="AdminApplications" 
              component={AdminApplicationsScreen}
              options={{ 
                title: 'Candidatures d\'hôtes',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="AdminProperties" 
              component={AdminPropertiesScreen}
              options={{ 
                title: 'Gestion des propriétés',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="AdminStats" 
              component={AdminStatsScreen}
              options={{ 
                title: 'Statistiques détaillées',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="AdminUsers" 
              component={AdminUsersScreen}
              options={{ 
                title: 'Gestion des utilisateurs',
                headerShown: false 
              }}
            />
            <Stack.Screen
              name="AdminProfileShare"
              component={AdminProfileShareScreen}
              options={{
                title: 'Partager les vitrines',
                headerShown: false,
              }}
            />
            <Stack.Screen
              name="AdminPushNotifications"
              component={AdminPushNotificationScreen}
              options={{
                title: 'Notifications push',
                headerShown: false,
              }}
            />
            <Stack.Screen
              name="AdminCommissionNotice"
              component={AdminCommissionNoticeScreen}
              options={{
                title: 'Nouvelles commissions',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="AdminIdentityDocuments" 
              component={AdminIdentityDocumentsScreen}
              options={{ 
                title: 'Documents d\'identité',
                headerShown: false 
              }}
            />
            <Stack.Screen
              name="AdminHostPaymentInfo"
              component={AdminHostPaymentInfoScreen}
              options={{
                title: 'Informations de paiement hôtes',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminNotifications"
              component={AdminNotificationsScreen}
              options={{
                title: 'Gestion des notifications',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminReviews"
              component={AdminReviewsScreen}
              options={{
                title: 'Validation des avis',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminVehicles"
              component={AdminVehiclesScreen}
              options={{
                title: 'Validation des véhicules',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminPenalties"
              component={AdminPenaltiesScreen}
              options={{
                title: 'Gestion des pénalités',
                headerShown: false
              }}
            />
            <Stack.Screen name="AdminSupport" component={AdminSupportInboxScreen} options={{ headerShown: false }} />
            <Stack.Screen name="AdminSupportThread" component={AdminSupportThreadScreen} options={{ headerShown: false }} />
            <Stack.Screen
              name="AdminRefunds"
              component={AdminRefundsScreen}
              options={{
                title: 'Remboursements',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminBookingManagement"
              component={AdminBookingManagementScreen}
              options={{
                title: 'Gestion réservation',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminBookingStatusList"
              component={AdminBookingStatusListScreen}
              options={{
                title: 'Réservations',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminRevenue"
              component={AdminRevenueScreen}
              options={{
                title: 'Revenus AkwaHome',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminPayouts"
              component={AdminPayoutsScreen}
              options={{
                title: 'Paiements hôtes/propriétaires',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminReferralPayouts"
              component={AdminReferralPayoutsScreen}
              options={{
                title: 'Payer parrainage',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminBookingCalculationTest"
              component={AdminBookingCalculationTestScreen}
              options={{
                title: 'Test des Calculs',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminCommissionPaymentTest"
              component={AdminCommissionPaymentTestScreen}
              options={{
                title: 'Test paiement commission',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminWaveTest"
              component={AdminWaveTestScreen}
              options={{
                title: 'Test paiement Wave',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminMonthlyRental"
              component={AdminMonthlyRentalScreen}
              options={{
                title: 'Locations mensuelles',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminHotels"
              component={AdminHotelsScreen}
              options={{
                title: 'Modération hôtels',
                headerShown: false,
              }}
            />
            <Stack.Screen
              name="AdminMediaLibrary"
              component={AdminMediaLibraryScreen}
              options={{
                title: 'Médiathèque',
                headerShown: false,
              }}
            />
            <Stack.Screen
              name="AdminFeatureFlags"
              component={AdminFeatureFlagsScreen}
              options={{
                title: 'Visibilité produits',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="AdminConversations"
              component={AdminConversationsScreen}
              options={{ title: 'Discussions', headerShown: false }}
            />
            <Stack.Screen
              name="AdminArrivals"
              component={AdminArrivalsScreen}
              options={{ title: 'Arrivées', headerShown: false }}
            />
            <Stack.Screen
              name="AdminReports"
              component={AdminReportsScreen}
              options={{ title: 'Signalements', headerShown: false }}
            />
            <Stack.Screen
              name="AdminPromoCampaigns"
              component={AdminPromoCampaignsScreen}
              options={{ title: 'Campagnes promo', headerShown: false }}
            />
            <Stack.Screen 
              name="EditProperty" 
              component={EditPropertyScreen}
              options={{ 
                title: 'Modifier la propriété',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="PropertyCalendar" 
              component={PropertyCalendarScreen}
              options={{ 
                title: 'Calendrier de disponibilité',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="PropertyManagement" 
              component={PropertyManagementScreen}
              options={{ 
                title: 'Gestion de la propriété',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="PropertyPricing" 
              component={PropertyPricingScreen}
              options={{ 
                title: 'Tarification',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="PropertyRules" 
              component={PropertyRulesScreen}
              options={{ 
                title: 'Règlement intérieur',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="PropertyReviews" 
              component={PropertyReviewsScreen}
              options={{ 
                title: 'Avis reçus',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="ModeTransition" 
              component={ModeTransitionScreen}
              options={{ 
                headerShown: false,
                gestureEnabled: false,
              }}
            />
        {/* Écran de test Supabase - visible uniquement en dev */}
        {__DEV__ && (
          <Stack.Screen 
            name="SupabaseTest" 
            component={SupabaseTestScreen}
            options={{ 
              title: 'Test Supabase',
              headerBackTitle: 'Retour'
            }}
          />
        )}
        <Stack.Screen 
          name="PdfViewer" 
          component={PdfViewerScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen 
          name="PrivacyPolicy" 
          component={PrivacyPolicyScreen}
          options={{ 
            title: 'Politique de confidentialité',
            headerShown: false 
          }}
        />
        <Stack.Screen 
          name="Terms" 
          component={TermsScreen}
          options={{ 
            title: "Conditions d'utilisation",
            headerShown: false 
          }}
        />
        {/* Écran de debug désactivé en production pour éviter l'exposition d'informations sensibles */}
        {__DEV__ && (
          <Stack.Screen 
            name="MessagingDebug" 
            component={require('../screens/MessagingDebugScreen').default}
            options={{ 
              title: 'Debug Messagerie',
              headerBackTitle: 'Retour'
            }}
          />
        )}
            <Stack.Screen 
              name="Conciergerie" 
              component={ConciergerieScreen}
              options={{ 
                title: 'Conciergerie',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="Vehicles" 
              component={VehiclesScreen}
              options={{ 
                title: 'Location de véhicules',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="VehicleDetails" 
              component={VehicleDetailsScreen}
              options={{ 
                title: 'Détails du véhicule',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="VehicleBooking" 
              component={VehicleBookingScreen}
              options={{ 
                title: 'Réservation véhicule',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="AddVehicle" 
              component={AddVehicleScreen}
              options={{ 
                title: 'Ajouter un véhicule',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="MyVehicles" 
              component={MyVehiclesScreen}
              options={{ 
                title: 'Mes véhicules',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="EditVehicle" 
              component={EditVehicleScreen}
              options={{ 
                title: 'Modifier le véhicule',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="VehicleManagement" 
              component={VehicleManagementScreen}
              options={{ 
                title: 'Gestion du véhicule',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="VehicleCalendar" 
              component={VehicleCalendarScreen}
              options={{ 
                title: 'Calendrier du véhicule',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="VehiclePricing" 
              component={VehiclePricingScreen}
              options={{ 
                title: 'Tarification du véhicule',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="VehicleReviews" 
              component={VehicleReviewsScreen}
              options={{ 
                title: 'Avis du véhicule',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="HostVehicleBookings" 
              component={HostVehicleBookingsScreen}
              options={{ 
                title: 'Réservations de véhicules',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="MyVehicleBookings" 
              component={MyVehicleBookingsScreen}
              options={{ 
                title: 'Mes réservations véhicules',
                headerShown: false,
              }}
            />
            <Stack.Screen 
              name="Penalties" 
              component={PenaltiesScreen}
              options={{ 
                title: 'Remboursements & Pénalités',
                headerShown: false 
              }}
            />
            <Stack.Screen 
              name="DeclareDispute" 
              component={DeclareDisputeScreen}
              options={{ 
                title: 'Déclarer un litige',
                headerShown: false 
              }}
            />
      </Stack.Navigator>
      </SaveSheetProvider>
      <StripeReturnHandler navigationRef={navigationRef} />
      <WaveReturnHandler />
      {updateRequired || seasonalCampaign ? null : <FeatureAnnouncementModal navigationRef={navigationRef} />}
      <PhoneRequiredPrompt suppressed={updateRequired} />
      <ReviewPrompt navigationRef={navigationRef} suppressed={updateRequired || !!seasonalCampaign} />
      {updateRequired ? null : <ChristmasPopup />}
      {updateRequired ? null : <NewYearPopup navigationRef={navigationRef} />}
      </AuthSessionFade>
      </AdminNotificationsProvider>
      </ToastProvider>
      </TabNotificationBadgesProvider>
    </NavigationContainer>
  );
};

export default AppNavigator;
