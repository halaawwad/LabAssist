import React from "react";
export const Platform = { OS: "ios" };
export const StyleSheet = { create: (x: any) => x, absoluteFill: {}, absoluteFillObject: {} };
export const useWindowDimensions = () => ({ height: 800, width: 390 });
export const AppState = { addEventListener: () => ({ remove: () => {} }) };
export const Keyboard = { addListener: () => ({ remove: () => {} }), dismiss: () => {} };
export const View = ({ children }: any) => <div>{children}</div>;
export const ScrollView = View,
  KeyboardAvoidingView = View,
  SafeAreaView = View;
export const ActivityIndicator = () => <div role="status">Loading</div>;
export const Image = () => null;
export const Animated = {
  Value: class {
    setValue() {}
  },
  View,
  loop: () => ({ start() {}, stop() {} }),
  sequence: () => ({}),
  timing: () => ({}),
};
export const AppText = ({ children, accessibilityRole }: any) => (
  <span role={accessibilityRole}>{children}</span>
);
export const Button = ({ title, onPress, loading, disabled }: any) => (
  <button disabled={disabled || loading} onClick={onPress}>
    {title}
  </button>
);
export const TextField = ({ label, onChangeText, value, secureTextEntry, editable }: any) => (
  <label>
    {label}
    <input
      aria-label={label}
      type={secureTextEntry ? "password" : "text"}
      value={value}
      disabled={editable === false}
      onChange={(e) => onChangeText(e.target.value)}
    />
  </label>
);
export const LanguageToggle = () => null;
export const TouchTarget = ({
  children,
  onPress,
  disabled,
  accessibilityLabel,
  accessibilityRole,
  style,
}: any) => {
  if (typeof style === "function") style({ pressed: false });
  return (
    <button
      aria-label={accessibilityLabel}
      role={accessibilityRole}
      disabled={disabled}
      onClick={onPress}
    >
      {children}
    </button>
  );
};
export const Pressable = TouchTarget;
export const MobileInput = React.forwardRef<HTMLInputElement, any>(
  ({ accessibilityLabel, onChangeText, secureTextEntry, onSubmitEditing, value }: any, ref) => (
    <input
      ref={ref}
      aria-label={accessibilityLabel}
      value={value}
      type={secureTextEntry ? "password" : "text"}
      onChange={(e) => onChangeText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") onSubmitEditing?.();
      }}
    />
  ),
);
export const MobileModal = ({ visible, children, onRequestClose }: any) =>
  visible ? (
    <div
      role="dialog"
      onKeyDown={(e) => {
        if (e.key === "Escape") onRequestClose?.();
      }}
    >
      {children}
    </div>
  ) : null;
