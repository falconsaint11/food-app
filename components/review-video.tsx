import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect } from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';

type Props = {
  // A public URL or a local file.
  uri: string;
  // Plays while true (on screen and on its slide), pauses otherwise.
  active: boolean;
  style?: StyleProp<ViewStyle>;
};

// A review video, Instagram style: loops muted while it's on screen, and a
// tap turns the sound on or off.
export function ReviewVideo({ uri, active, style }: Props) {
  const player = useVideoPlayer(uri, (newPlayer) => {
    newPlayer.loop = true;
    newPlayer.muted = true;
    // Muted videos don't stop music playing in another app.
    newPlayer.audioMixingMode = 'auto';
  });

  const { muted } = useEvent(player, 'mutedChange', {
    muted: player.muted,
  });

  useEffect(() => {
    if (active) {
      player.play();
    } else {
      player.pause();
    }
  }, [active, player]);

  return (
    <Pressable
      style={[styles.frame, style]}
      onPress={() => {
        // The player is a native object meant to be changed like this.
        // eslint-disable-next-line react-hooks/immutability
        player.muted = !player.muted;
      }}
      accessibilityRole="button"
      accessibilityLabel={muted ? 'Turn sound on' : 'Turn sound off'}
    >
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        nativeControls={false}
        allowsPictureInPicture={false}
      />
      <View style={styles.soundBadge} pointerEvents="none">
        <Text style={styles.soundIcon}>{muted ? '🔇' : '🔊'}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    aspectRatio: 4 / 5,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  soundBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  soundIcon: {
    fontSize: 14,
  },
});
