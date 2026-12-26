// Shows a language pack's status with download / delete actions.
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';

import { langLabel, PACK_MODEL, packBytesOnDisk, type Lang, type usePack } from './load-vectors';

const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
const thousands = (n: number) => `${Math.round(n / 1000)}k`;

interface PackCardProps {
  lang: Lang;
  pack: ReturnType<typeof usePack>;
  /** Show model details and a delete button (the Language packs screen). */
  manage?: boolean;
}

export function PackCard({ lang, pack, manage }: PackCardProps) {
  const { installed, progress, error, info } = pack;
  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <ThemedText type="smallBold">
        {langLabel(lang)} · {installed ? 'downloaded ✓' : 'not downloaded'}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {thousands(info.words)} words · {mb(installed ? packBytesOnDisk(lang) : info.bytes)}
        {manage ? ` · ${PACK_MODEL}` : ''}
      </ThemedText>
      {progress !== null ? (
        <View style={styles.row}>
          <ActivityIndicator />
          <ThemedText type="small">Downloading… {Math.round(progress * 100)}%</ThemedText>
        </View>
      ) : installed ? (
        manage && <Button title="Delete" variant="secondary" onPress={pack.remove} />
      ) : (
        <Button title={`Download (${mb(info.bytes)})`} onPress={pack.download} />
      )}
      {error ? <ThemedText themeColor="danger">{error}</ThemedText> : null}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
});
