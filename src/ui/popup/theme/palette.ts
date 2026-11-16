import type {Theme} from '../../../definitions';
import type {ParsedColorSchemeConfig} from '../../../utils/colorscheme-parser';

/**
 * Picking a palette (Catppuccin, Dracula, …) sets the page background and
 * text colours together, and remembers the palette's name for the dropdown.
 *
 * All three go out as ONE theme change. Sent as three, each is computed from
 * the same unchanged settings, so the last one overwrites the other two and
 * only the text colour changes: for most palettes that is no visible change
 * at all.
 */
export function getPaletteChange(isDark: boolean, name: string, schemes: ParsedColorSchemeConfig): Partial<Theme> | null {
    const palette = (isDark ? schemes.dark : schemes.light)[name];
    if (!palette) {
        return null;
    }
    return isDark ? {
        darkColorScheme: name,
        darkSchemeBackgroundColor: palette.backgroundColor,
        darkSchemeTextColor: palette.textColor,
    } : {
        lightColorScheme: name,
        lightSchemeBackgroundColor: palette.backgroundColor,
        lightSchemeTextColor: palette.textColor,
    };
}
