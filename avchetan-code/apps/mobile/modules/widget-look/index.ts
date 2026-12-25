import { requireOptionalNativeModule } from 'expo';

/** The widget's colours as Android keeps them: `light_background`, …, `dark_accent`, `mode`. */
export type WidgetLook = Record<
  `${'light' | 'dark'}_${'background' | 'hint' | 'accent'}` | 'mode',
  string
>;

/** The widget's colours (android/…/WidgetLookModule.kt); absent in tests and on the web. */
const native = requireOptionalNativeModule<{ setLook(look: WidgetLook): void }>('WidgetLook');

/** Hands the theme's colours to the home-screen widget, which draws itself in them. */
export function setWidgetLook(look: WidgetLook): void {
  native?.setLook(look);
}
