import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import CurrencyBadge from './CurrencyBadge';
import { akwaHomeLogo } from '../utils/brandLogo';

interface HeaderProps {
  // Props supprimées - plus de cloche
}

export const Header: React.FC<HeaderProps> = () => {

  return (
    <View style={styles.container}>
      <View style={styles.headerContent}>
        <View style={styles.logoContainer}>
          <Image 
            source={akwaHomeLogo}
            style={styles.logo}
            resizeMode="contain"
          />
          <Text style={styles.logoText}>AkwaHome</Text>
        </View>
        <CurrencyBadge />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    paddingTop: 0, // Supprimer le padding en haut
  },
  headerContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 13,
    backgroundColor: '#fff',
  },
  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logo: {
    // 44 + 2 × 13 = 70 px : même hauteur de barre qu'avec l'ancien logo (40 + 2 × 15).
    width: 44,
    height: 44,
    marginRight: 10,
  },
  logoText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2E7D32',
    marginLeft: 10,
  },
});
