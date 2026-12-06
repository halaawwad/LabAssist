import React from 'react'
export * from '../tests/native-primitives'
export const Linking = { openURL: (url: string) => ((globalThis as { __sprint5open?: (url: string) => Promise<void> }).__sprint5open ?? (async () => {}))(url) }
export const Pressable = ({ children, onPress, accessibilityLabel }: { children: React.ReactNode; onPress?: () => void; accessibilityLabel?: string }) => <button aria-label={accessibilityLabel} onClick={onPress}>{children}</button>
