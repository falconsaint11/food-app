import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';

async function choosePhoto(source: 'camera' | 'library') {
  const permission =
    source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();

  if (!permission.granted) {
    Alert.alert(
      source === 'camera'
        ? 'Camera permission needed'
        : 'Photo permission needed',
      source === 'camera'
        ? 'Allow camera access to take a photo.'
        : 'Allow photo access to add a photo.'
    );

    return null;
  }

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [4, 3],
    quality: 0.8,
  };

  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);

  return result.canceled ? null : result.assets[0].uri;
}

// Asks camera or library, then returns the photo's local uri, or null if the
// user cancels.
export function pickPhoto(title = 'Add a photo'): Promise<string | null> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      undefined,
      [
        {
          text: 'Take photo',
          onPress: () => choosePhoto('camera').then(resolve),
        },
        {
          text: 'Choose from library',
          onPress: () => choosePhoto('library').then(resolve),
        },
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
      ],
      { cancelable: true, onDismiss: () => resolve(null) }
    );
  });
}

// Videos on reviews are short for now.
export const MAX_VIDEO_SECONDS = 30;

async function chooseVideo(source: 'camera' | 'library') {
  const permission =
    source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();

  if (!permission.granted) {
    Alert.alert(
      source === 'camera'
        ? 'Camera permission needed'
        : 'Photo permission needed',
      source === 'camera'
        ? 'Allow camera access to record a video.'
        : 'Allow photo access to add a video.'
    );

    return null;
  }

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['videos'],
    // Lets you trim a longer video down to the limit.
    allowsEditing: true,
    videoMaxDuration: MAX_VIDEO_SECONDS,
    // Small enough to upload quickly over cell data.
    videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
    videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720,
  };

  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);

  if (result.canceled) return null;

  const asset = result.assets[0];

  // duration is in milliseconds.
  if (asset.duration && asset.duration > (MAX_VIDEO_SECONDS + 1) * 1000) {
    Alert.alert(
      'Video too long',
      `Videos can be up to ${MAX_VIDEO_SECONDS} seconds. Trim it and try again.`
    );
    return null;
  }

  return asset.uri;
}

// Asks camera or library, then returns the video's local uri, or null if
// the user cancels.
export function pickVideo(title = 'Add a video'): Promise<string | null> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      `Up to ${MAX_VIDEO_SECONDS} seconds.`,
      [
        {
          text: 'Record video',
          onPress: () => chooseVideo('camera').then(resolve),
        },
        {
          text: 'Choose from library',
          onPress: () => chooseVideo('library').then(resolve),
        },
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
      ],
      { cancelable: true, onDismiss: () => resolve(null) }
    );
  });
}
