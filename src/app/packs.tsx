// Language packs: what's downloaded, which model, how many words; download or delete.
import { ScrollView, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { PackCard } from '@/games/word/pack-card';
import { LANGS, PACK_MODEL, PACK_VERSION, usePack, type Lang } from '@/games/word/load-vectors';

function LangPack({ lang }: { lang: Lang }) {
  return <PackCard lang={lang} pack={usePack(lang)} manage />;
}

export default function PacksScreen() {
  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <ThemedText themeColor="textSecondary">
          Proximity scores hints with word vectors stored on this phone. Download a language once and play
          offline. In Wi-Fi games only the host needs it.
        </ThemedText>
        {LANGS.map((l) => (
          <LangPack key={l.code} lang={l.code} />
        ))}
        <ThemedText type="small" themeColor="textSecondary" style={styles.section}>
          Model: {PACK_MODEL}, pack v{PACK_VERSION}. Hints are scored by how many of the 100k most common words are
          closer to the secret word. Word vectors by Facebook AI Research (fastText), CC BY-SA 3.0.
        </ThemedText>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: Spacing.four,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  section: { marginTop: Spacing.three },
});
