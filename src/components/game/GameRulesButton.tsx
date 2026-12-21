import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GAME_POINTS_RULES, GAME_RULES_TEXT } from '../../games/gameConfig';

/** Bouton « ? » : comment jouer, barème et règlement (aligné sur le site). */
const GameRulesButton: React.FC<{ dark?: boolean }> = ({ dark = true }) => {
  const [open, setOpen] = useState(false);
  const [showRules, setShowRules] = useState(false);
  return (
    <>
      <TouchableOpacity
        style={[styles.btn, { backgroundColor: dark ? 'rgba(255,255,255,0.15)' : '#f1f5f9' }]}
        onPress={() => setOpen(true)}
        accessibilityLabel="Comment ça marche"
      >
        <Ionicons name="help-circle-outline" size={22} color={dark ? '#fff' : '#0f172a'} />
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.sheet} onPress={() => undefined}>
            <ScrollView>
              <View style={styles.head}>
                <Text style={styles.title}>Comment jouer</Text>
                <TouchableOpacity onPress={() => setOpen(false)} accessibilityLabel="Fermer">
                  <Ionicons name="close" size={22} color="#64748b" />
                </TouchableOpacity>
              </View>
              <View style={styles.examples}>
                <View style={[styles.example, { backgroundColor: '#fff7ed' }]}>
                  <Text style={styles.exampleWords}>
                    PORT{'\n'}P<Text style={{ color: '#ea580c' }}>A</Text>RT{'\n'}PA
                    <Text style={{ color: '#ea580c' }}>I</Text>T
                  </Text>
                  <Text style={styles.exampleTitle}>Mot à Mot</Text>
                  <Text style={styles.exampleText}>Change une lettre, que des vrais mots</Text>
                </View>
                <View style={[styles.example, { backgroundColor: '#f0fdfa' }]}>
                  <Text style={styles.exampleWords}>{'1 → 2\n↓\n4 ← 3'}</Text>
                  <Text style={styles.exampleTitle}>Zip</Text>
                  <Text style={styles.exampleText}>Relie les chiffres, remplis toute la grille</Text>
                </View>
              </View>
              <Text style={styles.section}>Points</Text>
              {GAME_POINTS_RULES.map((r) => (
                <View key={r.label} style={styles.row}>
                  <Text style={styles.rowLabel}>{r.label}</Text>
                  <Text style={styles.rowPts}>{r.points}</Text>
                </View>
              ))}
              <TouchableOpacity onPress={() => setShowRules((v) => !v)} style={{ marginTop: 12 }}>
                <Text style={styles.rulesToggle}>Règlement {showRules ? '▲' : '▼'}</Text>
              </TouchableOpacity>
              {showRules &&
                GAME_RULES_TEXT.map((t) => (
                  <Text key={t} style={styles.ruleText}>
                    • {t}
                  </Text>
                ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  btn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'center', padding: 20 },
  sheet: { backgroundColor: '#fff', borderRadius: 20, padding: 18, maxHeight: '85%' },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  examples: { flexDirection: 'row', gap: 10 },
  example: { flex: 1, borderRadius: 14, padding: 12, alignItems: 'center' },
  exampleWords: { fontWeight: '900', letterSpacing: 3, color: '#1e293b', textAlign: 'center', lineHeight: 20 },
  exampleTitle: { fontWeight: '700', color: '#0f172a', marginTop: 6, fontSize: 13 },
  exampleText: { fontSize: 11, color: '#475569', textAlign: 'center' },
  section: { fontWeight: '800', color: '#0f172a', marginTop: 16, marginBottom: 4 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e2e8f0',
  },
  rowLabel: { flex: 1, color: '#475569', fontSize: 13 },
  rowPts: { fontWeight: '800', color: '#ea580c', fontSize: 13 },
  rulesToggle: { fontWeight: '700', color: '#334155', fontSize: 13 },
  ruleText: { fontSize: 12, color: '#64748b', marginTop: 4 },
});

export default GameRulesButton;
