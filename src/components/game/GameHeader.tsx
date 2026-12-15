import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';

type Props = { title: string; subtitle?: string; showLeaderboard?: boolean };

const GameHeader: React.FC<Props> = ({ title, subtitle, showLeaderboard }) => {
  const navigation = useNavigation();
  return (
    <View style={styles.header}>
      <TouchableOpacity style={styles.side} onPress={() => navigation.goBack()} accessibilityLabel="Retour">
        <Ionicons name="arrow-back" size={22} color="#0f172a" />
      </TouchableOpacity>
      <View style={styles.center}>
        <Text style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      <View style={styles.side}>
        {showLeaderboard ? (
          <TouchableOpacity
            onPress={() => navigation.navigate('GameLeaderboard' as never)}
            accessibilityLabel="Classement"
          >
            <Ionicons name="trophy-outline" size={22} color="#0f172a" />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    backgroundColor: '#fff',
  },
  side: { width: 40, padding: 8, alignItems: 'center' },
  center: { flex: 1, alignItems: 'center' },
  title: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  subtitle: { fontSize: 12, color: '#64748b' },
});

export default GameHeader;
