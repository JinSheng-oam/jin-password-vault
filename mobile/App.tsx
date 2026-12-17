import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Main } from './src/Main';
import { PrismAppTheme } from './src/prism';
import { ThemeProvider } from './src/ui/theme';

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <PrismAppTheme>
          <Main />
        </PrismAppTheme>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
