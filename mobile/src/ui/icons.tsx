import React from 'react';
import { Image } from 'react-native';
import { colors } from './theme';

const icons = {
  search: require('../assets/icons/search.png'),
  lock: require('../assets/icons/lock.png'),
  check: require('../assets/icons/check.png'),
  left: require('../assets/icons/left.png'),
  copy: require('../assets/icons/copy.png'),
  shield: require('../assets/icons/shield.png'),
  key: require('../assets/icons/key.png'),
  edit: require('../assets/icons/edit.png'),
  refresh: require('../assets/icons/refresh.png'),
  eye: require('../assets/icons/eye.png'),
  eyeOff: require('../assets/icons/eye-off.png'),
  cloud: require('../assets/icons/cloud.png'),
  warning: require('../assets/icons/warning.png'),
  star: require('../assets/icons/star.png'),
  starFilled: require('../assets/icons/star-filled.png'),
  home: require('../assets/icons/home.png'),
  homeFilled: require('../assets/icons/home-filled.png'),
  folder: require('../assets/icons/folder.png'),
  settings: require('../assets/icons/settings.png'),
  plus: require('../assets/icons/plus.png'),
  right: require('../assets/icons/right.png'),
  mail: require('../assets/icons/mail.png'),
  server: require('../assets/icons/server.png'),
  user: require('../assets/icons/user.png'),
  github: require('../assets/icons/github.png'),
  notion: require('../assets/icons/notion.png'),
};
export type IconName = keyof typeof icons;
export function AppIcon({
  name,
  size = 22,
  color = colors.muted,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  return (
    <Image
      accessible={false}
      source={icons[name]}
      style={{ width: size, height: size, tintColor: color }}
    />
  );
}
