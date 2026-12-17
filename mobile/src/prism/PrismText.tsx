// src/prism/PrismText.tsx
// 语义排版组件：字阶、颜色都来自 Prism 主题。

import React from 'react';
import { Text, type TextProps, type TextStyle } from 'react-native';
import { usePrismTheme, type PrismTypographyVariant } from './theme';

export interface PrismTextProps extends TextProps {
  variant?: PrismTypographyVariant;
  color?: string;
  weight?: TextStyle['fontWeight'];
  align?: TextStyle['textAlign'];
  children?: React.ReactNode;
}

export function PrismText({
  variant = 'body',
  color,
  weight,
  align,
  style,
  children,
  ...rest
}: PrismTextProps) {
  const { scheme, typography } = usePrismTheme();
  const preset = typography[variant];
  return (
    <Text
      {...rest}
      style={[
        {
          fontSize: preset.fontSize,
          lineHeight: preset.lineHeight,
          fontWeight: weight ?? preset.fontWeight,
          color: color ?? scheme.onSurface,
        },
        align ? { textAlign: align } : null,
        style,
      ]}
    >
      {children}
    </Text>
  );
}
